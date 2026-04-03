import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { emitEvent } from '../lib/events.js';
import { parsePagination, paginatedResponse } from '../lib/pagination.js';
import { transformSubstep } from '../lib/transforms.js';
import type { AppEnv, SubStep } from '../types.js';

const substeps = new Hono<AppEnv>();
substeps.use('*', authMiddleware());

// Helper: verify a task belongs to the current user and return the task's user_id
function verifyTaskOwnership(taskId: string, userId: string): void {
  const db = getDb();
  const task = db.prepare(
    'SELECT id FROM tasks WHERE id = ? AND user_id = ?',
  ).get(taskId, userId);
  if (!task) {
    throw new HTTPException(404, { message: 'Task not found' });
  }
}

// Helper: verify a substep belongs to a task owned by the current user
function getOwnedSubstep(substepId: string, userId: string): SubStep {
  const db = getDb();
  const row = db.prepare(`
    SELECT s.* FROM substeps s
    JOIN tasks t ON t.id = s.task_id
    WHERE s.id = ? AND t.user_id = ?
  `).get(substepId, userId) as SubStep | undefined;

  if (!row) {
    throw new HTTPException(404, { message: 'Substep not found' });
  }
  return row;
}

// GET /tasks/:taskId/substeps?page=1&limit=100
substeps.get('/tasks/:taskId/substeps', (c) => {
  const userId = c.get('userId');
  const taskId = c.req.param('taskId');
  verifyTaskOwnership(taskId, userId);

  const db = getDb();
  const { limit, offset, page } = parsePagination(c, 100);

  const countRow = db.prepare(
    'SELECT COUNT(*) as total FROM substeps WHERE task_id = ?',
  ).get(taskId) as { total: number };

  const rows = db.prepare(
    'SELECT * FROM substeps WHERE task_id = ? ORDER BY "order" ASC LIMIT ? OFFSET ?',
  ).all(taskId, limit, offset) as SubStep[];

  return c.json(paginatedResponse(rows.map(transformSubstep), countRow.total, page, limit));
});

// POST /tasks/:taskId/substeps
substeps.post('/tasks/:taskId/substeps', async (c) => {
  const userId = c.get('userId');
  const taskId = c.req.param('taskId');
  verifyTaskOwnership(taskId, userId);

  const body = await c.req.json<{ text?: string; order?: number }>();
  if (!body.text?.trim()) {
    throw new HTTPException(400, { message: 'Text is required' });
  }

  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  let order = body.order;
  if (order === undefined) {
    const row = db.prepare(
      'SELECT MAX("order") as max_order FROM substeps WHERE task_id = ?',
    ).get(taskId) as { max_order: number | null };
    order = row.max_order !== null ? row.max_order + 1000 : 1000;
  }

  db.prepare(
    'INSERT INTO substeps (id, task_id, text, completed, completed_at, "order", created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, taskId, body.text.trim(), 0, null, order, now);

  const substep = db.prepare('SELECT * FROM substeps WHERE id = ?').get(id) as SubStep;

  emitEvent(userId, 'substep-created', { taskId, substep: transformSubstep(substep) });
  return c.json({ success: true, data: transformSubstep(substep) }, 201);
});

// PATCH /substeps/:id
substeps.patch('/substeps/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const existing = getOwnedSubstep(id, userId);

  const body = await c.req.json<{ text?: string; completed?: boolean; completed_at?: string | null; order?: number }>();
  const db = getDb();

  const updates: string[] = [];
  const values: unknown[] = [];

  if (body.text !== undefined) {
    updates.push('text = ?');
    values.push(body.text.trim());
  }
  if (body.completed !== undefined) {
    updates.push('completed = ?');
    values.push(body.completed ? 1 : 0);
  }
  if (body.completed_at !== undefined) {
    updates.push('completed_at = ?');
    values.push(body.completed_at);
  }
  if (body.order !== undefined) {
    updates.push('"order" = ?');
    values.push(body.order);
  }

  if (updates.length === 0) {
    return c.json({ success: true, data: transformSubstep(existing) });
  }

  values.push(id);
  db.prepare(`UPDATE substeps SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  const substep = db.prepare('SELECT * FROM substeps WHERE id = ?').get(id) as SubStep;
  emitEvent(userId, 'substep-updated', { taskId: existing.task_id, substep: transformSubstep(substep) });
  return c.json({ success: true, data: transformSubstep(substep) });
});

// DELETE /substeps/:id
substeps.delete('/substeps/:id', (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const existing = getOwnedSubstep(id, userId);

  const db = getDb();
  db.prepare('DELETE FROM substeps WHERE id = ?').run(id);

  emitEvent(userId, 'substep-deleted', { taskId: existing.task_id, substepId: id });
  return c.json({ success: true });
});

export default substeps;
