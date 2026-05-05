import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { emitEvent } from '../lib/events.js';
import { parsePagination, paginatedResponse } from '../lib/pagination.js';
import type { AppEnv, Task } from '../types.js';

const tasks = new Hono<AppEnv>();
tasks.use('*', authMiddleware());

// GET /tasks?group_id=xxx&status=active&q=search&page=1&limit=50
tasks.get('/', (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const { limit, offset, page } = parsePagination(c);

  const groupId = c.req.query('group_id');
  const status = c.req.query('status');
  const query = c.req.query('q');

  if (query) {
    // Search across title + transcripts
    const pattern = `%${query.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    let whereSql = `
      WHERE t.user_id = ?
        AND (t.title LIKE ? ESCAPE '\\' OR le.transcript LIKE ? ESCAPE '\\' OR le.cleaned_text LIKE ? ESCAPE '\\')
    `;
    const params: unknown[] = [userId, pattern, pattern, pattern];

    if (groupId) {
      whereSql += ' AND t.group_id = ?';
      params.push(groupId);
    }
    if (status) {
      whereSql += ' AND t.status = ?';
      params.push(status);
    }

    const countRow = db.prepare(`
      SELECT COUNT(DISTINCT t.id) as total FROM tasks t
      LEFT JOIN log_entries le ON le.task_id = t.id
      ${whereSql}
    `).get(...params) as { total: number };

    const rows = db.prepare(`
      SELECT DISTINCT t.* FROM tasks t
      LEFT JOIN log_entries le ON le.task_id = t.id
      ${whereSql}
      ORDER BY t.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Task[];

    return c.json(paginatedResponse(rows, countRow.total, page, limit));
  }

  let whereSql = 'WHERE user_id = ?';
  const params: unknown[] = [userId];

  if (groupId) {
    whereSql += ' AND group_id = ?';
    params.push(groupId);
  }
  if (status) {
    whereSql += ' AND status = ?';
    params.push(status);
  }

  const countRow = db.prepare(
    `SELECT COUNT(*) as total FROM tasks ${whereSql}`,
  ).get(...params) as { total: number };

  const rows = db.prepare(
    `SELECT * FROM tasks ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
  ).all(...params, limit, offset) as Task[];

  return c.json(paginatedResponse(rows, countRow.total, page, limit));
});

// POST /tasks
tasks.post('/', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const body = await c.req.json<{ title?: string; group_id?: string; description?: string | null }>();

  if (!body.title?.trim()) {
    throw new HTTPException(400, { message: 'Title is required' });
  }

  // If no group_id, use the user's default group
  let groupId = body.group_id;
  if (!groupId) {
    const defaultGroup = db.prepare(
      'SELECT id FROM groups WHERE user_id = ? AND is_default = 1',
    ).get(userId) as { id: string } | undefined;

    if (!defaultGroup) {
      throw new HTTPException(500, { message: 'No default group found for user' });
    }
    groupId = defaultGroup.id;
  } else {
    // Verify the group belongs to this user
    const group = db.prepare(
      'SELECT id FROM groups WHERE id = ? AND user_id = ?',
    ).get(groupId, userId);
    if (!group) {
      throw new HTTPException(404, { message: 'Group not found' });
    }
  }

  const id = randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO tasks (id, user_id, group_id, title, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, userId, groupId, body.title.trim(), body.description?.trim() ?? null, 'active', now);

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task;

  emitEvent(userId, 'task-created', { task });
  return c.json({ success: true, data: task }, 201);
});

// GET /tasks/:id
tasks.get('/:id', (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const id = c.req.param('id');

  const task = db.prepare(
    'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
  ).get(id, userId) as Task | undefined;

  if (!task) {
    throw new HTTPException(404, { message: 'Task not found' });
  }

  return c.json({ success: true, data: task });
});

// PATCH /tasks/:id
tasks.patch('/:id', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const id = c.req.param('id');
  const body = await c.req.json<{ title?: string; description?: string | null; status?: string; ended_at?: string | null; group_id?: string }>();

  // Verify ownership
  const existing = db.prepare(
    'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
  ).get(id, userId) as Task | undefined;

  if (!existing) {
    throw new HTTPException(404, { message: 'Task not found' });
  }

  const updates: string[] = [];
  const values: unknown[] = [];

  if (body.title !== undefined) {
    updates.push('title = ?');
    values.push(body.title.trim());
  }
  if (body.description !== undefined) {
    updates.push('description = ?');
    values.push(body.description?.trim() ?? null);
  }
  if (body.status !== undefined) {
    if (body.status !== 'active' && body.status !== 'completed') {
      throw new HTTPException(400, { message: 'Status must be "active" or "completed"' });
    }
    updates.push('status = ?');
    values.push(body.status);
  }
  if (body.ended_at !== undefined) {
    updates.push('ended_at = ?');
    values.push(body.ended_at);
  }
  if (body.group_id !== undefined) {
    // Verify the new group belongs to this user
    const group = db.prepare('SELECT id FROM groups WHERE id = ? AND user_id = ?').get(body.group_id, userId);
    if (!group) {
      throw new HTTPException(404, { message: 'Group not found' });
    }
    updates.push('group_id = ?');
    values.push(body.group_id);
  }

  if (updates.length === 0) {
    return c.json({ success: true, data: existing });
  }

  values.push(id);
  db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task;
  emitEvent(userId, 'task-updated', { task });
  return c.json({ success: true, data: task });
});

// DELETE /tasks/:id
tasks.delete('/:id', (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const id = c.req.param('id');

  const existing = db.prepare(
    'SELECT id FROM tasks WHERE id = ? AND user_id = ?',
  ).get(id, userId);

  if (!existing) {
    throw new HTTPException(404, { message: 'Task not found' });
  }

  // CASCADE handles log_entries, sessions, substeps
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);

  emitEvent(userId, 'task-deleted', { taskId: id });
  return c.json({ success: true });
});

export default tasks;
