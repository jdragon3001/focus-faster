import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { emitEvent } from '../lib/events.js';
import { transformGroup } from '../lib/transforms.js';
import type { AppEnv, Group } from '../types.js';

const groups = new Hono<AppEnv>();
groups.use('*', authMiddleware());

// GET /groups
groups.get('/', (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const rows = db.prepare(
    'SELECT * FROM groups WHERE user_id = ? ORDER BY "order" ASC, created_at ASC',
  ).all(userId) as Group[];

  return c.json({ success: true, data: rows.map(transformGroup) });
});

// POST /groups
groups.post('/', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json<{ name?: string; color?: string }>();

  if (!body.name?.trim()) {
    throw new HTTPException(400, { message: 'Name is required' });
  }

  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  // Get next order value
  const maxOrder = db.prepare(
    'SELECT MAX("order") as max_order FROM groups WHERE user_id = ?',
  ).get(userId) as { max_order: number | null };
  const order = (maxOrder.max_order ?? -1) + 1;

  db.prepare(
    'INSERT INTO groups (id, user_id, name, color, "order", is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, userId, body.name.trim(), body.color ?? null, order, 0, now);

  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(id) as Group;

  emitEvent(userId, 'group-created', { group: transformGroup(group) });
  return c.json({ success: true, data: transformGroup(group) }, 201);
});

// PATCH /groups/:id
groups.patch('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();

  const existing = db.prepare(
    'SELECT * FROM groups WHERE id = ? AND user_id = ?',
  ).get(id, userId) as Group | undefined;

  if (!existing) {
    throw new HTTPException(404, { message: 'Group not found' });
  }

  const body = await c.req.json<{ name?: string; color?: string | null; order?: number }>();

  const updates: string[] = [];
  const values: unknown[] = [];

  if (body.name !== undefined) {
    updates.push('name = ?');
    values.push(body.name.trim());
  }
  if (body.color !== undefined) {
    updates.push('color = ?');
    values.push(body.color);
  }
  if (body.order !== undefined) {
    updates.push('"order" = ?');
    values.push(body.order);
  }

  if (updates.length === 0) {
    return c.json({ success: true, data: transformGroup(existing) });
  }

  values.push(id);
  db.prepare(`UPDATE groups SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(id) as Group;
  emitEvent(userId, 'group-updated', { group: transformGroup(group) });
  return c.json({ success: true, data: transformGroup(group) });
});

// DELETE /groups/:id
//
// Preserves user data: any tasks that were in the deleted group are
// reassigned to the user's default group BEFORE the DELETE runs. We can't
// rely on the schema's ON DELETE CASCADE because that would silently
// destroy every task that lived in the group — a destructive surprise the
// user never asked for.
groups.delete('/:id', (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();

  const existing = db.prepare(
    'SELECT * FROM groups WHERE id = ? AND user_id = ?',
  ).get(id, userId) as Group | undefined;

  if (!existing) {
    throw new HTTPException(404, { message: 'Group not found' });
  }

  if (existing.is_default) {
    throw new HTTPException(400, { message: 'Cannot delete the default group' });
  }

  const defaultGroup = db.prepare(
    'SELECT id FROM groups WHERE user_id = ? AND is_default = 1',
  ).get(userId) as { id: string } | undefined;

  if (!defaultGroup) {
    // Should never happen — a default group is created on user registration
    // — but fail loudly rather than corrupt data.
    throw new HTTPException(500, { message: 'Default group missing for user' });
  }

  const txn = db.transaction(() => {
    // Reassign tasks first so the cascade from DELETE finds nothing to drop.
    db.prepare(
      'UPDATE tasks SET group_id = ? WHERE group_id = ? AND user_id = ?',
    ).run(defaultGroup.id, id, userId);
    db.prepare('DELETE FROM groups WHERE id = ?').run(id);
  });
  txn();

  emitEvent(userId, 'group-deleted', { groupId: id, reassignedTo: defaultGroup.id });
  return c.json({ success: true });
});

export default groups;
