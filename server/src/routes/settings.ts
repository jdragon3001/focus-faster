import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

function safeParseSettings(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw);
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const settings = new Hono<AppEnv>();
settings.use('*', authMiddleware());

// GET /settings
settings.get('/', (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const row = db.prepare(
    'SELECT settings FROM user_settings WHERE user_id = ?',
  ).get(userId) as { settings: string } | undefined;

  const parsed = row ? safeParseSettings(row.settings) : {};

  return c.json({ success: true, data: parsed });
});

// PUT /settings
settings.put('/', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const body = await c.req.json();

  // Upsert: merge with existing settings
  const existing = db.prepare(
    'SELECT settings FROM user_settings WHERE user_id = ?',
  ).get(userId) as { settings: string } | undefined;

  const current = existing ? safeParseSettings(existing.settings) : {};
  const merged = { ...current, ...body };
  const json = JSON.stringify(merged);

  if (json.length > 64 * 1024) {
    throw new HTTPException(413, { message: 'Settings payload too large' });
  }

  if (existing) {
    db.prepare('UPDATE user_settings SET settings = ? WHERE user_id = ?').run(json, userId);
  } else {
    db.prepare('INSERT INTO user_settings (user_id, settings) VALUES (?, ?)').run(userId, json);
  }

  return c.json({ success: true, data: merged });
});

// POST /settings/reset
settings.post('/reset', (c) => {
  const userId = c.get('userId');
  const db = getDb();

  db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(userId);

  return c.json({ success: true, data: {} });
});

export default settings;
