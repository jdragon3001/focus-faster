import { describe, it, expect, beforeEach } from 'vitest';
import {
  initDatabase,
  hasLocalUserData,
  wipeSqliteData,
  createTask,
  createGroup,
  getAllGroups,
  getAllTasks,
  enqueueSyncEntry,
  getPendingSyncEntries,
} from '../../electron/db';

beforeEach(() => {
  initDatabase(':memory:');
});

/**
 * Guards the sign-in data-loss fix. Signing in used to call wipeSqliteData()
 * unconditionally before pulling, so a user with local-only work lost all of it
 * the moment they signed into an existing account — and the renderer's "upload
 * first?" prompt was evaluated after the wipe, so it could never save anything.
 */
describe('hasLocalUserData', () => {
  it('is false on a fresh database that only has the seeded default group', () => {
    const groups = getAllGroups();
    expect(groups.length).toBe(1);
    expect(getAllTasks().length).toBe(0);

    expect(hasLocalUserData()).toBe(false);
  });

  it('is true once the user has created a task', () => {
    createTask('Local-only work worth keeping');

    expect(hasLocalUserData()).toBe(true);
  });

  it('is true once the user has created a second group', () => {
    createGroup('Side project');

    expect(hasLocalUserData()).toBe(true);
  });

  it('is false again after an explicit discard', () => {
    createTask('Throwaway');
    expect(hasLocalUserData()).toBe(true);

    wipeSqliteData();

    expect(hasLocalUserData()).toBe(false);
  });
});

/**
 * Guards the sync-now fix. wipeSqliteData() also clears _sync_queue, so the old
 * "wipe -> pull -> processQueue" order discarded every edit made while offline
 * before it could be pushed. The queue must survive until it is processed.
 */
describe('offline sync queue', () => {
  it('is destroyed by a wipe, which is why a wipe must not precede processing', () => {
    enqueueSyncEntry({
      id: 'q1',
      table_name: 'tasks',
      row_id: 'task-1',
      operation: 'upsert',
      payload: JSON.stringify({ title: 'edited offline' }),
    });
    expect(getPendingSyncEntries().length).toBe(1);

    wipeSqliteData();

    expect(getPendingSyncEntries().length).toBe(0);
  });

  it('retains queued edits when no wipe happens', () => {
    enqueueSyncEntry({
      id: 'q1',
      table_name: 'tasks',
      row_id: 'task-1',
      operation: 'upsert',
      payload: JSON.stringify({ title: 'edited offline' }),
    });
    enqueueSyncEntry({
      id: 'q2',
      table_name: 'substeps',
      row_id: 'step-1',
      operation: 'delete',
      payload: null,
    });

    expect(getPendingSyncEntries().length).toBe(2);
  });
});
