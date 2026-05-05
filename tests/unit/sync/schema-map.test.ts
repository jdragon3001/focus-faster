import { describe, it, expect } from 'vitest';
import { sqliteToPostgres, postgresToSqlite } from '../../../electron/sync/schema-map';

describe('sqliteToPostgres', () => {
  describe('groups', () => {
    it('renames order to sort_order and casts is_default to boolean', () => {
      const sqlite = { id: 'g1', name: 'General', color: null, order: 0, is_default: 1, created_at: '2024-01-01T00:00:00.000Z' };
      const pg = sqliteToPostgres('groups', sqlite, 'user-123');

      expect(pg.sort_order).toBe(0);
      expect(pg.is_default).toBe(true);
      expect(pg.user_id).toBe('user-123');
      expect(pg.order).toBeUndefined();
    });

    it('handles is_default = 0', () => {
      const sqlite = { id: 'g2', name: 'Work', color: '#ff0000', order: 1, is_default: 0, created_at: '2024-01-01T00:00:00.000Z' };
      const pg = sqliteToPostgres('groups', sqlite, 'u1');

      expect(pg.is_default).toBe(false);
    });

    it('preserves null color', () => {
      const sqlite = { id: 'g1', name: 'Test', color: null, order: 0, is_default: 0, created_at: '2024-01-01T00:00:00.000Z' };
      const pg = sqliteToPostgres('groups', sqlite, 'u1');

      expect(pg.color).toBeNull();
    });
  });

  describe('tasks', () => {
    it('adds user_id and preserves all fields', () => {
      const sqlite = { id: 't1', group_id: 'g1', title: 'My Task', description: null, status: 'active', created_at: '2024-01-01T00:00:00.000Z', ended_at: null };
      const pg = sqliteToPostgres('tasks', sqlite, 'u1');

      expect(pg.user_id).toBe('u1');
      expect(pg.id).toBe('t1');
      expect(pg.title).toBe('My Task');
      expect(pg.description).toBeNull();
      expect(pg.ended_at).toBeNull();
    });
  });

  describe('substeps', () => {
    it('renames order to sort_order and casts completed to boolean', () => {
      const sqlite = { id: 'ss1', task_id: 't1', text: 'Step 1', completed: 0, completed_at: null, order: 1000, created_at: '2024-01-01T00:00:00.000Z' };
      const pg = sqliteToPostgres('substeps', sqlite, 'u1');

      expect(pg.sort_order).toBe(1000);
      expect(pg.completed).toBe(false);
      expect(pg.user_id).toBe('u1');
      expect(pg.order).toBeUndefined();
    });

    it('handles completed = 1', () => {
      const sqlite = { id: 'ss1', task_id: 't1', text: 'Done', completed: 1, completed_at: '2024-01-01T12:00:00.000Z', order: 2000, created_at: '2024-01-01T00:00:00.000Z' };
      const pg = sqliteToPostgres('substeps', sqlite, 'u1');

      expect(pg.completed).toBe(true);
      expect(pg.completed_at).toBe('2024-01-01T12:00:00.000Z');
    });
  });

  describe('sessions', () => {
    it('adds user_id and preserves all fields', () => {
      const sqlite = { id: 'ses1', task_id: 't1', started_at: '2024-01-01T10:00:00.000Z', ended_at: null, last_heartbeat_at: '2024-01-01T10:05:00.000Z', summary: null };
      const pg = sqliteToPostgres('sessions', sqlite, 'u1');

      expect(pg.user_id).toBe('u1');
      expect(pg.started_at).toBe('2024-01-01T10:00:00.000Z');
    });
  });

  describe('log_entries', () => {
    it('adds user_id and preserves all fields', () => {
      const sqlite = { id: 'le1', task_id: 't1', session_id: 'ses1', transcript: 'hello', cleaned_text: 'Hello.', created_at: '2024-01-01T10:01:00.000Z' };
      const pg = sqliteToPostgres('log_entries', sqlite, 'u1');

      expect(pg.user_id).toBe('u1');
      expect(pg.transcript).toBe('hello');
      expect(pg.cleaned_text).toBe('Hello.');
    });
  });
});

describe('postgresToSqlite', () => {
  describe('groups', () => {
    it('renames sort_order to order and casts is_default to integer', () => {
      const pg = { id: 'g1', user_id: 'u1', name: 'General', color: null, sort_order: 0, is_default: true, created_at: '2024-01-01T00:00:00.000Z' };
      const sqlite = postgresToSqlite('groups', pg);

      expect(sqlite.order).toBe(0);
      expect(sqlite.is_default).toBe(1);
      expect(sqlite.user_id).toBeUndefined();
      expect(sqlite.sort_order).toBeUndefined();
    });

    it('handles is_default = false', () => {
      const pg = { id: 'g2', user_id: 'u1', name: 'Work', color: '#ff0', sort_order: 1, is_default: false, created_at: '2024-01-01T00:00:00.000Z' };
      const sqlite = postgresToSqlite('groups', pg);

      expect(sqlite.is_default).toBe(0);
    });
  });

  describe('substeps', () => {
    it('renames sort_order to order and casts completed to integer', () => {
      const pg = { id: 'ss1', user_id: 'u1', task_id: 't1', text: 'Step 1', completed: false, completed_at: null, sort_order: 1000, created_at: '2024-01-01T00:00:00.000Z' };
      const sqlite = postgresToSqlite('substeps', pg);

      expect(sqlite.order).toBe(1000);
      expect(sqlite.completed).toBe(0);
      expect(sqlite.user_id).toBeUndefined();
    });

    it('handles completed = true', () => {
      const pg = { id: 'ss1', user_id: 'u1', task_id: 't1', text: 'Done', completed: true, completed_at: '2024-01-01T12:00:00.000Z', sort_order: 2000, created_at: '2024-01-01T00:00:00.000Z' };
      const sqlite = postgresToSqlite('substeps', pg);

      expect(sqlite.completed).toBe(1);
    });
  });

  describe('tasks', () => {
    it('strips user_id and preserves all other fields', () => {
      const pg = { id: 't1', user_id: 'u1', group_id: 'g1', title: 'Task', description: 'desc', status: 'active', created_at: '2024-01-01T00:00:00.000Z', ended_at: null };
      const sqlite = postgresToSqlite('tasks', pg);

      expect(sqlite.user_id).toBeUndefined();
      expect(sqlite.id).toBe('t1');
      expect(sqlite.description).toBe('desc');
    });
  });
});

describe('round-trip', () => {
  it('groups: sqlite -> postgres -> sqlite preserves data', () => {
    const original = { id: 'g1', name: 'General', color: null, order: 0, is_default: 1, created_at: '2024-01-01T00:00:00.000Z' };
    const pg = sqliteToPostgres('groups', original, 'u1');
    const roundTripped = postgresToSqlite('groups', pg);

    expect(roundTripped.id).toBe(original.id);
    expect(roundTripped.name).toBe(original.name);
    expect(roundTripped.color).toBe(original.color);
    expect(roundTripped.order).toBe(original.order);
    expect(roundTripped.is_default).toBe(original.is_default);
    expect(roundTripped.created_at).toBe(original.created_at);
  });

  it('substeps: sqlite -> postgres -> sqlite preserves data', () => {
    const original = { id: 'ss1', task_id: 't1', text: 'Do it', completed: 1, completed_at: '2024-01-01T12:00:00.000Z', order: 3000, created_at: '2024-01-01T00:00:00.000Z' };
    const pg = sqliteToPostgres('substeps', original, 'u1');
    const roundTripped = postgresToSqlite('substeps', pg);

    expect(roundTripped.order).toBe(original.order);
    expect(roundTripped.completed).toBe(original.completed);
    expect(roundTripped.completed_at).toBe(original.completed_at);
  });
});
