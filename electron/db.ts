import Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import type { Task, SubStep, LogEntry, Group } from '../src/shared/types';

let db: Database.Database;

// ---------- Lifecycle ----------

export function initDatabase(customDbPath?: string): void {
  // Re-initialising (sign-out does this) previously orphaned the old handle,
  // leaking a WAL-mode file descriptor per sign-out cycle.
  if (db) {
    try {
      db.close();
    } catch {
      // Already closed; nothing to do.
    }
  }

  let dbPath: string;
  if (customDbPath) {
    dbPath = customDbPath;
  } else {
    const dataDir = path.join(app.getPath('userData'), 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    dbPath = path.join(dataDir, 'focus.db');
  }

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT,
      "order" INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      group_id TEXT REFERENCES groups(id),
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      ended_at TEXT
    );
  `);

  // Migration: add group_id column to tasks if missing (existing DBs)
  const taskCols = db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
  if (!taskCols.some((c) => c.name === 'group_id')) {
    db.exec('ALTER TABLE tasks ADD COLUMN group_id TEXT REFERENCES groups(id)');
  }

  // Ensure a default group exists
  const defaultGroup = db.prepare('SELECT id FROM groups WHERE is_default = 1').get() as { id: string } | undefined;
  if (!defaultGroup) {
    const gId = randomUUID();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO groups (id, name, "order", is_default, created_at) VALUES (?, ?, ?, ?, ?)').run(gId, 'General', 0, 1, now);
    // Assign existing tasks to the default group
    db.prepare('UPDATE tasks SET group_id = ? WHERE group_id IS NULL').run(gId);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS substeps (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      text TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      "order" INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS log_entries (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      transcript TEXT NOT NULL,
      cleaned_text TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // Migration: add description column to tasks if missing (existing DBs)
  const taskColsAfterGroup = db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
  if (!taskColsAfterGroup.some((c) => c.name === 'description')) {
    db.exec('ALTER TABLE tasks ADD COLUMN description TEXT');
  }

  // Table-rebuild migrations need FK checks off (DROP TABLE fails if other tables reference it)
  db.pragma('foreign_keys = OFF');

  // Clean up leftover temp tables from prior failed migrations
  db.exec('DROP TABLE IF EXISTS log_entries_new');
  db.exec('DROP TABLE IF EXISTS tasks_new');

  // Migration: drop sessions table and session_id from log_entries (existing DBs)
  const tableList = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
  if (tableList.some(t => t.name === 'sessions')) {
    const logCols = db.prepare("PRAGMA table_info(log_entries)").all() as { name: string }[];
    if (logCols.some(c => c.name === 'session_id')) {
      db.exec(`
        CREATE TABLE log_entries_new (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL REFERENCES tasks(id),
          transcript TEXT NOT NULL,
          cleaned_text TEXT,
          created_at TEXT NOT NULL
        );
        INSERT OR IGNORE INTO log_entries_new (id, task_id, transcript, cleaned_text, created_at)
          SELECT id, task_id, transcript, cleaned_text, created_at FROM log_entries;
        DROP TABLE log_entries;
        ALTER TABLE log_entries_new RENAME TO log_entries;
      `);
    }
    db.exec('DROP TABLE IF EXISTS sessions');
  }

  // Migration: drop status column from tasks (existing DBs)
  const taskColsForStatus = db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
  if (taskColsForStatus.some(c => c.name === 'status')) {
    db.exec(`
      CREATE TABLE tasks_new (
        id TEXT PRIMARY KEY,
        group_id TEXT REFERENCES groups(id),
        title TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL,
        ended_at TEXT
      );
      INSERT OR IGNORE INTO tasks_new (id, group_id, title, description, created_at, ended_at)
        SELECT id, group_id, title, description, created_at, ended_at FROM tasks;
      DROP TABLE tasks;
      ALTER TABLE tasks_new RENAME TO tasks;
    `);
  }

  // Re-enable FK checks
  db.pragma('foreign_keys = ON');

  // Migration: add updated_at to all data tables for sync tracking
  const dataTables = ['groups', 'tasks', 'substeps', 'log_entries'];
  const timestampSource: Record<string, string> = {
    groups: 'created_at', tasks: 'created_at', substeps: 'created_at',
    log_entries: 'created_at',
  };
  for (const table of dataTables) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'updated_at')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN updated_at TEXT`);
      db.exec(`UPDATE ${table} SET updated_at = ${timestampSource[table]} WHERE updated_at IS NULL`);
    }
  }

  // Sync metadata table — tracks per-table last-pulled timestamp
  db.exec(`
    CREATE TABLE IF NOT EXISTS _sync_meta (
      table_name TEXT PRIMARY KEY,
      last_pulled_at TEXT
    );
  `);

  // Sync queue — offline changes waiting to be pushed
  db.exec(`
    CREATE TABLE IF NOT EXISTS _sync_queue (
      id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      row_id TEXT NOT NULL,
      operation TEXT NOT NULL CHECK(operation IN ('upsert', 'delete')),
      payload TEXT,
      created_at TEXT NOT NULL,
      retries INTEGER NOT NULL DEFAULT 0
    );
  `);

}

export function closeDatabase(): void {
  if (db) {
    db.close();
  }
}

// ---------- Helpers ----------

function mapSubstep(row: Record<string, unknown>): SubStep {
  return {
    ...(row as unknown as SubStep),
    completed: Boolean(row.completed),
  };
}

// ---------- Tasks ----------

const stmts = {
  get insertTask() {
    return db.prepare(
      'INSERT INTO tasks (id, group_id, title, description, created_at) VALUES (?, ?, ?, ?, ?)'
    );
  },
  get getTask() {
    return db.prepare('SELECT * FROM tasks WHERE id = ?');
  },
  get getAllTasks() {
    return db.prepare('SELECT * FROM tasks ORDER BY created_at DESC');
  },
  get updateTask() {
    // built dynamically
    return null as never;
  },

  // Substeps
  get insertSubstep() {
    return db.prepare(
      'INSERT INTO substeps (id, task_id, text, completed, completed_at, "order", created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
  },
  get getSubsteps() {
    return db.prepare(
      'SELECT * FROM substeps WHERE task_id = ? ORDER BY "order" ASC'
    );
  },
  get maxSubstepOrder() {
    return db.prepare(
      'SELECT MAX("order") as max_order FROM substeps WHERE task_id = ?'
    );
  },
  get deleteSubstep() {
    return db.prepare('DELETE FROM substeps WHERE id = ?');
  },
  get getSubstep() {
    return db.prepare('SELECT * FROM substeps WHERE id = ?');
  },

  // Log entries
  get insertLogEntry() {
    return db.prepare(
      'INSERT INTO log_entries (id, task_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?)'
    );
  },
  get getLogEntries() {
    return db.prepare(
      'SELECT * FROM log_entries WHERE task_id = ? ORDER BY created_at ASC'
    );
  },
};

// ---------- Task CRUD ----------

export function createTask(title: string, groupId?: string, description?: string | null): Task {
  const id = randomUUID();
  const now = new Date().toISOString();

  let gId = groupId;
  if (!gId) {
    const defaultGroup = db.prepare('SELECT id FROM groups WHERE is_default = 1').get() as { id: string } | undefined;
    gId = defaultGroup?.id;
  }

  stmts.insertTask.run(id, gId, title, description ?? null, now);
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(now, id);
  return stmts.getTask.get(id) as Task;
}

export function getTask(id: string): Task | undefined {
  return stmts.getTask.get(id) as Task | undefined;
}

export function getAllTasks(groupId?: string | null): Task[] {
  if (groupId) {
    return db.prepare('SELECT * FROM tasks WHERE group_id = ? ORDER BY created_at DESC').all(groupId) as Task[];
  }
  return stmts.getAllTasks.all() as Task[];
}

const ALLOWED_TASK_COLUMNS = new Set(['title', 'description', 'ended_at', 'group_id']);

export function updateTask(
  id: string,
  fields: Partial<Pick<Task, 'title' | 'description' | 'ended_at' | 'group_id'>>
): Task | undefined {
  const keys = (Object.keys(fields) as (keyof typeof fields)[]).filter(k => ALLOWED_TASK_COLUMNS.has(k));
  if (keys.length === 0) return getTask(id);

  const setClauses = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare(`UPDATE tasks SET ${setClauses} WHERE id = ?`).run(...values, id);
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  return stmts.getTask.get(id) as Task | undefined;
}

export function searchTasks(query: string): Task[] {
  const pattern = `%${query.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
  return db.prepare(`
    SELECT DISTINCT t.* FROM tasks t
    LEFT JOIN log_entries le ON le.task_id = t.id
    WHERE t.title LIKE @pattern ESCAPE '\\'
       OR le.transcript LIKE @pattern ESCAPE '\\'
       OR le.cleaned_text LIKE @pattern ESCAPE '\\'
    ORDER BY t.created_at DESC
  `).all({ pattern }) as Task[];
}

export function deleteTask(id: string): void {
  const txn = db.transaction(() => {
    db.prepare('DELETE FROM log_entries WHERE task_id = ?').run(id);
    db.prepare('DELETE FROM substeps WHERE task_id = ?').run(id);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  });
  txn();
}

// ---------- Substep CRUD ----------

export function createSubstep(
  taskId: string,
  text: string,
  order?: number
): SubStep {
  const id = randomUUID();
  const now = new Date().toISOString();

  if (order === undefined) {
    const row = stmts.maxSubstepOrder.get(taskId) as {
      max_order: number | null;
    };
    order = row.max_order !== null ? row.max_order + 1000 : 1000;
  }

  stmts.insertSubstep.run(id, taskId, text, 0, null, order, now);
  db.prepare('UPDATE substeps SET updated_at = ? WHERE id = ?').run(now, id);
  return mapSubstep(stmts.getSubstep.get(id) as Record<string, unknown>);
}

export function getSubsteps(taskId: string): SubStep[] {
  const rows = stmts.getSubsteps.all(taskId) as Record<string, unknown>[];
  return rows.map(mapSubstep);
}

export function updateSubstep(
  id: string,
  fields: Partial<Pick<SubStep, 'text' | 'completed' | 'completed_at' | 'order'>>
): SubStep | undefined {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (keys.length === 0) {
    const row = stmts.getSubstep.get(id) as Record<string, unknown> | undefined;
    return row ? mapSubstep(row) : undefined;
  }

  const setClauses = keys
    .map((k) => {
      if (k === 'order') return '"order" = ?';
      return `${k} = ?`;
    })
    .join(', ');

  const values = keys.map((k) => {
    const val = fields[k];
    if (k === 'completed') return val ? 1 : 0;
    return val as string | number | null;
  });

  db.prepare(`UPDATE substeps SET ${setClauses} WHERE id = ?`).run(
    ...values,
    id
  );
  db.prepare('UPDATE substeps SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);

  const row = stmts.getSubstep.get(id) as Record<string, unknown> | undefined;
  return row ? mapSubstep(row) : undefined;
}

export function reorderSubstep(id: string, newOrder: number): SubStep | undefined {
  db.prepare('UPDATE substeps SET "order" = ?, updated_at = ? WHERE id = ?').run(newOrder, new Date().toISOString(), id);
  const row = stmts.getSubstep.get(id) as Record<string, unknown> | undefined;
  return row ? mapSubstep(row) : undefined;
}

export function deleteSubstep(id: string): void {
  stmts.deleteSubstep.run(id);
}

// ---------- Log Entry CRUD ----------

export function createLogEntry(
  taskId: string,
  transcript: string
): LogEntry {
  const id = randomUUID();
  const now = new Date().toISOString();
  stmts.insertLogEntry.run(id, taskId, transcript, null, now);
  db.prepare('UPDATE log_entries SET updated_at = ? WHERE id = ?').run(now, id);
  return db.prepare('SELECT * FROM log_entries WHERE id = ?').get(id) as LogEntry;
}

export function deleteLogEntry(id: string): string | undefined {
  const entry = db.prepare('SELECT task_id FROM log_entries WHERE id = ?').get(id) as { task_id: string } | undefined;
  if (!entry) return undefined;
  db.prepare('DELETE FROM log_entries WHERE id = ?').run(id);
  return entry.task_id;
}

export function updateLogEntry(
  id: string,
  fields: Partial<Pick<LogEntry, 'transcript' | 'cleaned_text'>>
): LogEntry | undefined {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (keys.length === 0) {
    return db.prepare('SELECT * FROM log_entries WHERE id = ?').get(id) as
      | LogEntry
      | undefined;
  }

  const setClauses = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare(`UPDATE log_entries SET ${setClauses} WHERE id = ?`).run(
    ...values,
    id
  );
  db.prepare('UPDATE log_entries SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  return db.prepare('SELECT * FROM log_entries WHERE id = ?').get(id) as
    | LogEntry
    | undefined;
}

export function getLogEntries(taskId: string): LogEntry[] {
  return stmts.getLogEntries.all(taskId) as LogEntry[];
}

// ---------- Group CRUD ----------

function mapGroup(row: Record<string, unknown>): Group {
  return {
    ...(row as unknown as Group),
    is_default: Boolean(row.is_default),
  };
}

export function getAllGroups(): Group[] {
  const rows = db.prepare('SELECT * FROM groups ORDER BY "order" ASC').all() as Record<string, unknown>[];
  return rows.map(mapGroup);
}

export function createGroup(name: string, color?: string): Group {
  const id = randomUUID();
  const now = new Date().toISOString();
  const maxOrder = db.prepare('SELECT MAX("order") as max_order FROM groups').get() as { max_order: number | null };
  const order = (maxOrder.max_order ?? 0) + 1;
  db.prepare('INSERT INTO groups (id, name, color, "order", is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, color ?? null, order, 0, now, now);
  return mapGroup(db.prepare('SELECT * FROM groups WHERE id = ?').get(id) as Record<string, unknown>);
}

export function updateGroup(id: string, fields: Partial<Pick<Group, 'name' | 'color' | 'order'>>): Group | undefined {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (keys.length === 0) {
    const row = db.prepare('SELECT * FROM groups WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? mapGroup(row) : undefined;
  }
  const setClauses = keys.map((k) => k === 'order' ? '"order" = ?' : `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k] as string | number | null);
  db.prepare(`UPDATE groups SET ${setClauses} WHERE id = ?`).run(...values, id);
  db.prepare('UPDATE groups SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  const row = db.prepare('SELECT * FROM groups WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapGroup(row) : undefined;
}

/// Deleting a group deletes everything in it, matching the server's
/// ON DELETE CASCADE on tasks.group_id. Done explicitly because the local
/// SQLite schema declares `group_id TEXT REFERENCES groups(id)` with no
/// ON DELETE clause while `foreign_keys = ON`, so a bare group DELETE would
/// fail with a constraint violation rather than cascade.
export function deleteGroup(id: string): void {
  const group = db.prepare('SELECT is_default FROM groups WHERE id = ?').get(id) as { is_default: number } | undefined;
  if (!group || group.is_default) return; // Can't delete the default group

  const txn = db.transaction(() => {
    db.prepare(`
      DELETE FROM log_entries
      WHERE task_id IN (SELECT id FROM tasks WHERE group_id = ?)
    `).run(id);
    db.prepare(`
      DELETE FROM substeps
      WHERE task_id IN (SELECT id FROM tasks WHERE group_id = ?)
    `).run(id);
    db.prepare('DELETE FROM tasks WHERE group_id = ?').run(id);
    db.prepare('DELETE FROM groups WHERE id = ?').run(id);
  });
  txn();
}

/// What a group delete would destroy, for the confirmation dialog.
export function getGroupDeleteImpact(id: string): { tasks: number; logs: number } {
  const row = db.prepare(`
    SELECT
      (SELECT count(*) FROM tasks WHERE group_id = ?) AS tasks,
      (SELECT count(*) FROM log_entries
        WHERE task_id IN (SELECT id FROM tasks WHERE group_id = ?)) AS logs
  `).get(id, id) as { tasks: number; logs: number };
  return { tasks: row.tasks, logs: row.logs };
}

// ---------- Reports ----------

export function getCompletedTasksInRange(
  startDate: string,
  endDate: string,
  groupId?: string | null,
): Task[] {
  if (groupId) {
    return db.prepare(`
      SELECT * FROM tasks
      WHERE ended_at IS NOT NULL
        AND ended_at >= ? AND ended_at < ?
        AND group_id = ?
      ORDER BY ended_at DESC
    `).all(startDate, endDate, groupId) as Task[];
  }
  return db.prepare(`
    SELECT * FROM tasks
    WHERE ended_at IS NOT NULL
      AND ended_at >= ? AND ended_at < ?
    ORDER BY ended_at DESC
  `).all(startDate, endDate) as Task[];
}

export function getLogEntriesInRange(
  startDate: string,
  endDate: string,
  taskIds?: string[],
): LogEntry[] {
  if (taskIds && taskIds.length > 0) {
    const CHUNK_SIZE = 500;
    const results: LogEntry[] = [];
    for (let i = 0; i < taskIds.length; i += CHUNK_SIZE) {
      const chunk = taskIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = db.prepare(`
        SELECT * FROM log_entries
        WHERE created_at >= ? AND created_at < ?
          AND task_id IN (${placeholders})
        ORDER BY created_at ASC
      `).all(startDate, endDate, ...chunk) as LogEntry[];
      results.push(...rows);
    }
    return results.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  return db.prepare(`
    SELECT * FROM log_entries
    WHERE created_at >= ? AND created_at < ?
    ORDER BY created_at ASC
  `).all(startDate, endDate) as LogEntry[];
}

// ---------- Sync Helpers ----------

type SyncTableName = 'groups' | 'tasks' | 'substeps' | 'log_entries';

export function getRowsSince(table: SyncTableName, since: string): Record<string, unknown>[] {
  return db.prepare(`SELECT * FROM ${table} WHERE updated_at > ? ORDER BY updated_at ASC`).all(since) as Record<string, unknown>[];
}

export function getAllRows(table: SyncTableName): Record<string, unknown>[] {
  return db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
}

export function upsertFromRemote(table: SyncTableName, row: Record<string, unknown>): void {
  const id = row.id as string;
  const remoteUpdatedAt = row.updated_at as string | null;

  const existing = db.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).get(id) as { updated_at: string | null } | undefined;
  if (existing && remoteUpdatedAt && existing.updated_at) {
    const localMs = new Date(existing.updated_at).getTime();
    const remoteMs = new Date(remoteUpdatedAt).getTime();
    if (localMs >= remoteMs) return;
  }

  const keys = Object.keys(row);
  const placeholders = keys.map(() => '?').join(', ');
  const updates = keys.filter((k) => k !== 'id').map((k) => `${k === 'order' ? '"order"' : k} = excluded.${k === 'order' ? '"order"' : k}`).join(', ');
  const columns = keys.map((k) => k === 'order' ? '"order"' : k).join(', ');

  db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}`)
    .run(...keys.map((k) => row[k]));
}

export function deleteRowById(table: SyncTableName, id: string): void {
  db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
}

export function getSyncMeta(tableName: string): string | null {
  const row = db.prepare('SELECT last_pulled_at FROM _sync_meta WHERE table_name = ?').get(tableName) as { last_pulled_at: string | null } | undefined;
  return row?.last_pulled_at ?? null;
}

export function setSyncMeta(tableName: string, lastPulledAt: string): void {
  db.prepare('INSERT OR REPLACE INTO _sync_meta (table_name, last_pulled_at) VALUES (?, ?)').run(tableName, lastPulledAt);
}

/**
 * True when this machine holds user-created content locally.
 *
 * A brand-new local database is seeded with a single default group and nothing
 * else, so "more than one group, or any task" means the user has actually put
 * work in here that would be destroyed by adopting a cloud account's data.
 */
export function hasLocalUserData(): boolean {
  const groups = db.prepare('SELECT COUNT(*) AS n FROM groups').get() as { n: number };
  const tasks = db.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number };
  return tasks.n > 0 || groups.n > 1;
}

export function wipeSqliteData(): void {
  const txn = db.transaction(() => {
    db.exec('DELETE FROM log_entries');
    db.exec('DELETE FROM substeps');
    db.exec('DELETE FROM tasks');
    db.exec('DELETE FROM groups');
    db.exec('DELETE FROM _sync_meta');
    db.exec('DELETE FROM _sync_queue');
  });
  txn();
}

// Sync queue operations
export function enqueueSyncEntry(entry: { id: string; table_name: string; row_id: string; operation: string; payload: string | null }): void {
  db.prepare('INSERT OR REPLACE INTO _sync_queue (id, table_name, row_id, operation, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    entry.id, entry.table_name, entry.row_id, entry.operation, entry.payload, new Date().toISOString()
  );
}

export function dequeueSyncEntry(id: string): void {
  db.prepare('DELETE FROM _sync_queue WHERE id = ?').run(id);
}

export function getPendingSyncEntries(): Array<{ id: string; table_name: string; row_id: string; operation: string; payload: string | null; created_at: string; retries: number }> {
  return db.prepare('SELECT * FROM _sync_queue ORDER BY created_at ASC').all() as Array<{ id: string; table_name: string; row_id: string; operation: string; payload: string | null; created_at: string; retries: number }>;
}

export function incrementSyncRetry(id: string): void {
  db.prepare('UPDATE _sync_queue SET retries = retries + 1 WHERE id = ?').run(id);
}

export function clearSyncQueue(): void {
  db.exec('DELETE FROM _sync_queue');
}
