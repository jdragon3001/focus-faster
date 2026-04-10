import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { emitEvent } from '../lib/events.js';
import { parsePagination, paginatedResponse } from '../lib/pagination.js';
import type { AppEnv, LogEntry } from '../types.js';

const logEntries = new Hono<AppEnv>();
logEntries.use('*', authMiddleware());

// Helper: verify task ownership
function verifyTaskOwnership(taskId: string, userId: string): void {
  const db = getDb();
  const task = db.prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId);
  if (!task) {
    throw new HTTPException(404, { message: 'Task not found' });
  }
}

// GET /tasks/:taskId/logs?page=1&limit=100
logEntries.get('/tasks/:taskId/logs', (c) => {
  const userId = c.get('userId');
  const taskId = c.req.param('taskId');
  verifyTaskOwnership(taskId, userId);

  const db = getDb();
  const { limit, offset, page } = parsePagination(c, 100);

  const countRow = db.prepare(
    'SELECT COUNT(*) as total FROM log_entries WHERE task_id = ?',
  ).get(taskId) as { total: number };

  const rows = db.prepare(
    'SELECT * FROM log_entries WHERE task_id = ? ORDER BY created_at ASC LIMIT ? OFFSET ?',
  ).all(taskId, limit, offset) as LogEntry[];

  return c.json(paginatedResponse(rows, countRow.total, page, limit));
});

// POST /tasks/:taskId/logs (manual log entry, no audio)
logEntries.post('/tasks/:taskId/logs', async (c) => {
  const userId = c.get('userId');
  const taskId = c.req.param('taskId');
  verifyTaskOwnership(taskId, userId);

  const body = await c.req.json<{ session_id?: string; transcript?: string }>();
  if (!body.session_id || !body.transcript?.trim()) {
    throw new HTTPException(400, { message: 'session_id and transcript are required' });
  }

  // Verify session belongs to this task
  const db = getDb();
  const session = db.prepare(
    'SELECT id FROM sessions WHERE id = ? AND task_id = ?',
  ).get(body.session_id, taskId);
  if (!session) {
    throw new HTTPException(404, { message: 'Session not found for this task' });
  }

  const id = randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, taskId, body.session_id, body.transcript.trim(), null, now);

  const entry = db.prepare('SELECT * FROM log_entries WHERE id = ?').get(id) as LogEntry;

  emitEvent(userId, 'log-entry-created', { taskId, entry });
  return c.json({ success: true, data: entry }, 201);
});

// PATCH /logs/:id
logEntries.patch('/logs/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  const db = getDb();
  const existing = db.prepare(`
    SELECT le.* FROM log_entries le
    JOIN tasks t ON t.id = le.task_id
    WHERE le.id = ? AND t.user_id = ?
  `).get(id, userId) as LogEntry | undefined;

  if (!existing) {
    throw new HTTPException(404, { message: 'Log entry not found' });
  }

  const body = await c.req.json<{ transcript?: string; cleaned_text?: string }>();

  const updates: string[] = [];
  const values: unknown[] = [];

  if (body.transcript !== undefined) {
    updates.push('transcript = ?');
    values.push(body.transcript);
  }
  if (body.cleaned_text !== undefined) {
    updates.push('cleaned_text = ?');
    values.push(body.cleaned_text);
  }

  if (updates.length === 0) {
    return c.json({ success: true, data: existing });
  }

  values.push(id);
  db.prepare(`UPDATE log_entries SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  const entry = db.prepare('SELECT * FROM log_entries WHERE id = ?').get(id) as LogEntry;
  emitEvent(userId, 'log-entry-updated', { taskId: existing.task_id, entry });
  return c.json({ success: true, data: entry });
});

// POST /logs/:id/move — reassign a log entry to a different task.
// Creates a fresh session on the target task for the moved entry so the
// sessions view stays coherent.
logEntries.post('/logs/:id/move', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  const db = getDb();
  const existing = db.prepare(`
    SELECT le.* FROM log_entries le
    JOIN tasks t ON t.id = le.task_id
    WHERE le.id = ? AND t.user_id = ?
  `).get(id, userId) as LogEntry | undefined;

  if (!existing) {
    throw new HTTPException(404, { message: 'Log entry not found' });
  }

  const body = await c.req.json<{ target_task_id?: string }>();
  if (!body.target_task_id) {
    throw new HTTPException(400, { message: 'target_task_id is required' });
  }
  if (body.target_task_id === existing.task_id) {
    return c.json({ success: true, data: existing });
  }

  const now = new Date().toISOString();
  const newSessionId = randomUUID();
  const sourceTaskId = existing.task_id;
  const targetTaskId = body.target_task_id;

  // Perform ownership + status checks inside the transaction so a concurrent
  // delete/complete of the target task can't slip between the check and the
  // insert. Throwing inside the txn callback rolls everything back cleanly.
  const txn = db.transaction(() => {
    const target = db.prepare(
      'SELECT id, status FROM tasks WHERE id = ? AND user_id = ?',
    ).get(targetTaskId, userId) as { id: string; status: 'active' | 'completed' } | undefined;

    if (!target) {
      throw new HTTPException(404, { message: 'Target task not found' });
    }
    if (target.status !== 'active') {
      throw new HTTPException(400, { message: 'Cannot move a log entry onto a completed task' });
    }

    // Always create a dedicated "moved" session so the origin is visually
    // clear in the target task's timeline. Starts and ends at the move time.
    db.prepare(
      'INSERT INTO sessions (id, task_id, started_at, ended_at, last_heartbeat_at) VALUES (?, ?, ?, ?, ?)',
    ).run(newSessionId, targetTaskId, now, now, now);

    db.prepare(
      'UPDATE log_entries SET task_id = ?, session_id = ? WHERE id = ?',
    ).run(targetTaskId, newSessionId, id);
  });
  txn();

  const moved = db.prepare('SELECT * FROM log_entries WHERE id = ?').get(id) as LogEntry;

  // Tell both task views about the move.
  emitEvent(userId, 'log-entry-deleted', { taskId: sourceTaskId, entryId: id });
  emitEvent(userId, 'log-entry-created', { taskId: targetTaskId, entry: moved });

  return c.json({ success: true, data: moved });
});

// DELETE /logs/:id
logEntries.delete('/logs/:id', (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  const db = getDb();
  const existing = db.prepare(`
    SELECT le.* FROM log_entries le
    JOIN tasks t ON t.id = le.task_id
    WHERE le.id = ? AND t.user_id = ?
  `).get(id, userId) as LogEntry | undefined;

  if (!existing) {
    throw new HTTPException(404, { message: 'Log entry not found' });
  }

  db.prepare('DELETE FROM log_entries WHERE id = ?').run(id);

  emitEvent(userId, 'log-entry-deleted', { taskId: existing.task_id, entryId: id });
  return c.json({ success: true });
});

export default logEntries;
