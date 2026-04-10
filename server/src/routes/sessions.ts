import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { emitEvent } from '../lib/events.js';
import { generateSessionSummary } from '../services/claude.js';
import { parsePagination, paginatedResponse } from '../lib/pagination.js';
import { logger } from '../lib/logger.js';
import type { AppEnv, Session, SubStep, LogEntry } from '../types.js';

const sessions = new Hono<AppEnv>();
sessions.use('*', authMiddleware());

// Helper: verify task ownership
function verifyTaskOwnership(taskId: string, userId: string): void {
  const db = getDb();
  const task = db.prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId);
  if (!task) {
    throw new HTTPException(404, { message: 'Task not found' });
  }
}

// Helper: verify session belongs to user's task
function getOwnedSession(sessionId: string, userId: string): Session & { task_title: string } {
  const db = getDb();
  const row = db.prepare(`
    SELECT s.*, t.title as task_title FROM sessions s
    JOIN tasks t ON t.id = s.task_id
    WHERE s.id = ? AND t.user_id = ?
  `).get(sessionId, userId) as (Session & { task_title: string }) | undefined;

  if (!row) {
    throw new HTTPException(404, { message: 'Session not found' });
  }
  return row;
}

// GET /tasks/:taskId/sessions?page=1&limit=50
sessions.get('/tasks/:taskId/sessions', (c) => {
  const userId = c.get('userId');
  const taskId = c.req.param('taskId');
  verifyTaskOwnership(taskId, userId);

  const db = getDb();
  const { limit, offset, page } = parsePagination(c);

  const countRow = db.prepare(
    'SELECT COUNT(*) as total FROM sessions WHERE task_id = ?',
  ).get(taskId) as { total: number };

  const rows = db.prepare(
    'SELECT * FROM sessions WHERE task_id = ? ORDER BY started_at ASC LIMIT ? OFFSET ?',
  ).all(taskId, limit, offset) as Session[];

  return c.json(paginatedResponse(rows, countRow.total, page, limit));
});

// GET /sessions/:id
sessions.get('/sessions/:id', (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const session = getOwnedSession(id, userId);

  // Return without the joined task_title
  const { task_title: _, ...sessionData } = session;
  return c.json({ success: true, data: sessionData });
});

// POST /tasks/:taskId/sessions (start a session)
sessions.post('/tasks/:taskId/sessions', (c) => {
  const userId = c.get('userId');
  const taskId = c.req.param('taskId');
  verifyTaskOwnership(taskId, userId);

  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)',
  ).run(id, taskId, now, now);

  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Session;

  emitEvent(userId, 'session-started', { taskId, session });
  return c.json({ success: true, data: session }, 201);
});

// POST /sessions/:id/heartbeat — presence ping from client
sessions.post('/sessions/:id/heartbeat', (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const existing = getOwnedSession(id, userId);

  if (existing.ended_at) {
    // Session already closed (likely by sweeper). Tell the client so it can
    // start a fresh one rather than keep pinging a dead row.
    return c.json({ success: false, error: 'session_ended' }, 410);
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE sessions SET last_heartbeat_at = ? WHERE id = ?').run(now, id);

  return c.json({ success: true, data: { last_heartbeat_at: now } });
});

// POST /sessions/:id/end
sessions.post('/sessions/:id/end', (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const existing = getOwnedSession(id, userId);

  if (existing.ended_at) {
    throw new HTTPException(400, { message: 'Session already ended' });
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE sessions SET ended_at = ? WHERE id = ?').run(now, id);

  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Session;

  emitEvent(userId, 'session-ended', { taskId: existing.task_id, session });

  // Generate summary asynchronously
  const taskTitle = existing.task_title;
  const substeps = db.prepare(
    'SELECT * FROM substeps WHERE task_id = ? ORDER BY "order" ASC',
  ).all(existing.task_id) as SubStep[];
  const logEntries = db.prepare(
    'SELECT * FROM log_entries WHERE session_id = ? ORDER BY created_at ASC',
  ).all(id) as LogEntry[];

  generateSessionSummary({
    taskTitle,
    substeps: substeps.map((s) => ({
      text: s.text,
      completed: Boolean(s.completed),
    })),
    sessionLogs: logEntries.map((e) => ({
      text: e.cleaned_text || e.transcript,
    })),
  }).then((summary) => {
    if (summary) {
      db.prepare('UPDATE sessions SET summary = ? WHERE id = ?').run(summary, id);
      const updated = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Session;
      emitEvent(userId, 'session-summary', { taskId: existing.task_id, session: updated });
    }
  }).catch((err) => {
    logger.error('Failed to generate session summary', err, { sessionId: id, taskId: existing.task_id });
  });

  return c.json({ success: true, data: session });
});

export default sessions;
