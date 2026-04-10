import { describe, it, expect, beforeEach } from 'vitest';
import { initDatabase, getDb } from '../../src/db/connection.js';
import { sweepIdleSessions, IDLE_CUTOFF_MS } from '../../src/services/session-sweeper.js';
import { randomUUID } from 'node:crypto';

describe('session sweeper', () => {
  beforeEach(() => {
    initDatabase(':memory:');

    // Seed a user, group, task so sweeper can JOIN them.
    const db = getDb();
    const now = new Date().toISOString();
    const userId = 'user-1';
    const groupId = 'group-1';
    const taskId = 'task-1';
    db.prepare(
      'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    ).run(userId, 'sweep@test.dev', 'hash', now);
    db.prepare(
      'INSERT INTO groups (id, user_id, name, "order", is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(groupId, userId, 'General', 0, 1, now);
    db.prepare(
      'INSERT INTO tasks (id, user_id, group_id, title, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(taskId, userId, groupId, 'Task 1', 'active', now);
  });

  function insertSession(opts: { started: Date; heartbeat: Date | null; ended: Date | null }) {
    const id = randomUUID();
    getDb().prepare(
      'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at, ended_at) VALUES (?, ?, ?, ?, ?)',
    ).run(id, 'task-1', opts.started.toISOString(), opts.heartbeat?.toISOString() ?? null, opts.ended?.toISOString() ?? null);
    return id;
  }

  it('closes sessions whose heartbeat is older than the cutoff', () => {
    const now = new Date('2026-04-09T12:00:00Z');
    const stale = new Date(now.getTime() - IDLE_CUTOFF_MS - 5_000);
    const id = insertSession({ started: stale, heartbeat: stale, ended: null });

    const closed = sweepIdleSessions(now);
    expect(closed).toBe(1);

    const row = getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(id) as { ended_at: string };
    expect(row.ended_at).toBe(stale.toISOString());
  });

  it('leaves fresh sessions alone', () => {
    const now = new Date('2026-04-09T12:00:00Z');
    const fresh = new Date(now.getTime() - 10_000);
    const id = insertSession({ started: fresh, heartbeat: fresh, ended: null });

    const closed = sweepIdleSessions(now);
    expect(closed).toBe(0);

    const row = getDb().prepare('SELECT ended_at FROM sessions WHERE id = ?').get(id) as { ended_at: string | null };
    expect(row.ended_at).toBeNull();
  });

  it('is a no-op on sessions already ended', () => {
    const now = new Date('2026-04-09T12:00:00Z');
    const past = new Date(now.getTime() - IDLE_CUTOFF_MS - 10_000);
    insertSession({ started: past, heartbeat: past, ended: past });

    const closed = sweepIdleSessions(now);
    expect(closed).toBe(0);
  });

  it('closes sessions missing last_heartbeat_at (legacy rows)', () => {
    const now = new Date('2026-04-09T12:00:00Z');
    const past = new Date(now.getTime() - IDLE_CUTOFF_MS - 10_000);
    const id = insertSession({ started: past, heartbeat: null, ended: null });

    const closed = sweepIdleSessions(now);
    expect(closed).toBe(1);

    const row = getDb().prepare('SELECT ended_at FROM sessions WHERE id = ?').get(id) as { ended_at: string };
    // Falls back to started_at when heartbeat is null.
    expect(row.ended_at).toBe(past.toISOString());
  });
});
