import { getDb } from '../db/connection.js';
import { emitEvent } from '../lib/events.js';
import { logger } from '../lib/logger.js';
import type { Session } from '../types.js';

/**
 * Presence-based session sweeper.
 *
 * A session is considered "live" only while the client is actively pinging
 * POST /sessions/:id/heartbeat. If no heartbeat arrives for IDLE_CUTOFF_MS,
 * the sweeper closes the session and sets ended_at = last_heartbeat_at,
 * so the stored duration reflects real presence, not wall-clock time while
 * the tab was closed / the laptop was asleep / the app was quit.
 */

export const HEARTBEAT_INTERVAL_MS = 15_000;
export const IDLE_CUTOFF_MS = 60_000;
export const SWEEP_INTERVAL_MS = 30_000;

interface SweepRow extends Session {
  user_id: string;
}

export function sweepIdleSessions(now: Date = new Date()): number {
  const db = getDb();
  const cutoffIso = new Date(now.getTime() - IDLE_CUTOFF_MS).toISOString();

  // System-wide scan is intentional: the sweeper runs in the trusted server
  // process on a timer, with no request/user context. The join to tasks is
  // purely to retrieve user_id for per-user SSE notifications, not for
  // access control. `cutoffIso` is parameterized — no injection surface.
  const rows = db.prepare(`
    SELECT s.*, t.user_id as user_id
    FROM sessions s
    JOIN tasks t ON t.id = s.task_id
    WHERE s.ended_at IS NULL
      AND (s.last_heartbeat_at IS NULL OR s.last_heartbeat_at < ?)
  `).all(cutoffIso) as SweepRow[];

  if (rows.length === 0) return 0;

  const update = db.prepare(
    'UPDATE sessions SET ended_at = COALESCE(last_heartbeat_at, started_at) WHERE id = ? AND ended_at IS NULL',
  );

  let closed = 0;
  for (const row of rows) {
    const result = update.run(row.id);
    if (result.changes === 0) continue;
    closed++;

    const updated = db.prepare('SELECT * FROM sessions WHERE id = ?').get(row.id) as Session | undefined;
    if (updated) {
      emitEvent(row.user_id, 'session-ended', { taskId: row.task_id, session: updated, reason: 'idle-sweep' });
    }
  }

  return closed;
}

let sweepInterval: NodeJS.Timeout | null = null;

export function startSessionSweeper(): void {
  // Run immediately at startup to close orphans from a previous crash/restart.
  try {
    const closed = sweepIdleSessions();
    if (closed > 0) logger.info('Swept orphaned sessions at startup', { closed });
  } catch (err) {
    logger.error('Startup session sweep failed', err);
  }

  sweepInterval = setInterval(() => {
    try {
      const closed = sweepIdleSessions();
      if (closed > 0) logger.info('Session sweep closed idle sessions', { closed });
    } catch (err) {
      logger.error('Session sweep failed', err);
    }
  }, SWEEP_INTERVAL_MS);
}

export function stopSessionSweeper(): void {
  if (sweepInterval) {
    clearInterval(sweepInterval);
    sweepInterval = null;
  }
}
