import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initDatabase } from '../../electron/db';
import { initState } from '../../electron/state';

const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron');
  return {
    ...actual,
    ipcMain: {
      handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
        handlers.set(channel, handler);
      },
      on: () => {},
      removeHandler: () => {},
    },
    BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
    dialog: { showMessageBox: vi.fn() },
    app: {
      getPath: () => '/tmp/focus-test',
      quit: () => {},
      on: () => {},
      getName: () => 'Focus',
      getVersion: () => '1.0.0',
    },
  };
});

vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs');
  const stubs = {
    existsSync: () => false,
    readFileSync: () => '{}',
    writeFileSync: () => {},
    mkdirSync: () => {},
    createReadStream: () => ({}),
    unlinkSync: () => {},
  };
  return { ...actual, ...stubs, default: { ...actual, ...stubs } };
});

// Pretend we are signed in and syncing, and record everything pushed upstream.
type Push = { table: string; rowId: string; op: string; row?: Record<string, unknown> };
const pushes: Push[] = [];

vi.mock('../../electron/sync', async () => {
  const actual = await vi.importActual<typeof import('../../electron/sync')>('../../electron/sync');
  return { ...actual, getSyncMode: () => 'synced' };
});

vi.mock('../../electron/sync/push', () => ({
  pushChange: (table: string, rowId: string, op: string, row?: Record<string, unknown>) => {
    pushes.push({ table, rowId, op, row });
    return Promise.resolve();
  },
  processQueue: () => Promise.resolve(),
}));

import { registerIpcHandlers } from '../../electron/ipc-handlers';
import * as db from '../../electron/db';

function invoke(channel: string, ...args: unknown[]): unknown {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  return handler({}, ...args);
}

beforeEach(() => {
  handlers.clear();
  pushes.length = 0;
  initDatabase(':memory:');
  initState();
  registerIpcHandlers();
});

describe('delete-group', () => {
  it('deletes the group and everything in it', () => {
    // Deleting a group is meant to delete its contents. The local SQLite schema
    // has no ON DELETE CASCADE (and foreign_keys = ON), so this only works
    // because deleteGroup removes the children explicitly.
    const group = db.createGroup('Client work');
    const task = db.createTask('Ship the thing', group.id);
    db.createSubstep(task.id, 'Write it');
    db.createLogEntry(task.id, 'Did the thing');

    invoke('delete-group', group.id);

    expect(db.getAllGroups().some((g) => g.id === group.id)).toBe(false);
    expect(db.getTask(task.id)).toBeUndefined();
    expect(db.getSubsteps(task.id)).toHaveLength(0);
    expect(db.getLogEntries(task.id)).toHaveLength(0);
  });

  it('leaves tasks in other groups untouched', () => {
    const doomed = db.createGroup('Client work');
    const keeper = db.createGroup('Personal');
    const doomedTask = db.createTask('Ship the thing', doomed.id);
    const keptTask = db.createTask('Keep me', keeper.id);

    invoke('delete-group', doomed.id);

    expect(db.getTask(doomedTask.id)).toBeUndefined();
    expect(db.getTask(keptTask.id)).toBeDefined();
  });

  it('reports what a delete would destroy, for the confirmation dialog', () => {
    const group = db.createGroup('Client work');
    const task = db.createTask('Ship the thing', group.id);
    db.createLogEntry(task.id, 'Did the thing');
    db.createLogEntry(task.id, 'Did more');

    expect(invoke('get-group-delete-impact', group.id)).toEqual({ tasks: 1, logs: 2 });
  });

  it('pushes the deletions upstream', () => {
    const group = db.createGroup('Client work');
    const task = db.createTask('Ship the thing', group.id);

    invoke('delete-group', group.id);

    expect(pushes.some((p) => p.table === 'tasks' && p.rowId === task.id && p.op === 'delete')).toBe(true);
    expect(pushes.some((p) => p.table === 'groups' && p.rowId === group.id && p.op === 'delete')).toBe(true);
    // Nothing may be pushed as an upsert — that would resurrect a deleted row.
    expect(pushes.every((p) => p.op === 'delete')).toBe(true);
  });

  it('refuses to delete the default group and pushes nothing', () => {
    const defaultGroup = db.getAllGroups().find((g) => g.is_default)!;
    const task = db.createTask('Keep me', defaultGroup.id);

    invoke('delete-group', defaultGroup.id);

    expect(db.getAllGroups().some((g) => g.id === defaultGroup.id)).toBe(true);
    expect(db.getTask(task.id)).toBeDefined();
    expect(pushes).toHaveLength(0);
  });

  it('ignores an unknown group id', () => {
    const before = db.getAllGroups().length;

    invoke('delete-group', 'does-not-exist');

    expect(db.getAllGroups()).toHaveLength(before);
    expect(pushes).toHaveLength(0);
  });
});
