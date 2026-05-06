import Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import type { Task, SubStep, LogEntry, Session, Group } from '../src/shared/types';

let db: Database.Database;

// ---------- Lifecycle ----------

export function initDatabase(customDbPath?: string): void {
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
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed')),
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

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      started_at TEXT NOT NULL,
      ended_at TEXT,
      last_heartbeat_at TEXT,
      summary TEXT
    );

    CREATE TABLE IF NOT EXISTS log_entries (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      session_id TEXT NOT NULL REFERENCES sessions(id),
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

  // Migration: add last_heartbeat_at column if missing (existing DBs)
  const sessionCols = db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[];
  if (!sessionCols.some((c) => c.name === 'last_heartbeat_at')) {
    db.exec('ALTER TABLE sessions ADD COLUMN last_heartbeat_at TEXT');
    db.exec('UPDATE sessions SET last_heartbeat_at = started_at WHERE ended_at IS NULL AND last_heartbeat_at IS NULL');
  }

  // Migration: add updated_at to all data tables for sync tracking
  const dataTables = ['groups', 'tasks', 'substeps', 'sessions', 'log_entries'];
  const timestampSource: Record<string, string> = {
    groups: 'created_at', tasks: 'created_at', substeps: 'created_at',
    sessions: 'started_at', log_entries: 'created_at',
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

  // On startup, immediately sweep any orphaned sessions from a prior crash.
  sweepIdleSessions();
}

// ---------- Session Sweeper ----------

export const SESSION_IDLE_CUTOFF_MS = 60_000;

export function sweepIdleSessions(now: Date = new Date()): Session[] {
  if (!db) return [];
  const cutoffIso = new Date(now.getTime() - SESSION_IDLE_CUTOFF_MS).toISOString();
  const rows = db.prepare(`
    SELECT * FROM sessions
    WHERE ended_at IS NULL
      AND (last_heartbeat_at IS NULL OR last_heartbeat_at < ?)
  `).all(cutoffIso) as Session[];

  const update = db.prepare(
    'UPDATE sessions SET ended_at = COALESCE(last_heartbeat_at, started_at) WHERE id = ? AND ended_at IS NULL',
  );

  const closed: Session[] = [];
  for (const row of rows) {
    const r = update.run(row.id);
    if (r.changes > 0) {
      const updated = db.prepare('SELECT * FROM sessions WHERE id = ?').get(row.id) as Session | undefined;
      if (updated) closed.push(updated);
    }
  }
  return closed;
}

export function heartbeatSession(id: string): Session | undefined {
  const now = new Date().toISOString();
  db.prepare('UPDATE sessions SET last_heartbeat_at = ? WHERE id = ? AND ended_at IS NULL').run(now, id);
  return stmts.getSession.get(id) as Session | undefined;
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
      'INSERT INTO tasks (id, group_id, title, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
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
      'INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
  },
  get getLogEntries() {
    return db.prepare(
      'SELECT * FROM log_entries WHERE task_id = ? ORDER BY created_at ASC'
    );
  },
  get getLogEntriesBySession() {
    return db.prepare(
      'SELECT * FROM log_entries WHERE session_id = ? ORDER BY created_at ASC'
    );
  },

  // Sessions
  get insertSession() {
    return db.prepare(
      'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)'
    );
  },
  get getSession() {
    return db.prepare('SELECT * FROM sessions WHERE id = ?');
  },
  get getSessionsByTask() {
    return db.prepare(
      'SELECT * FROM sessions WHERE task_id = ? ORDER BY started_at ASC'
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

  stmts.insertTask.run(id, gId, title, description ?? null, 'active', now);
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

const ALLOWED_TASK_COLUMNS = new Set(['title', 'description', 'status', 'ended_at', 'group_id']);

export function updateTask(
  id: string,
  fields: Partial<Pick<Task, 'title' | 'description' | 'status' | 'ended_at' | 'group_id'>>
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
    db.prepare('DELETE FROM sessions WHERE task_id = ?').run(id);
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
  sessionId: string,
  transcript: string
): LogEntry {
  const id = randomUUID();
  const now = new Date().toISOString();
  stmts.insertLogEntry.run(id, taskId, sessionId, transcript, null, now);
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

export function getLogEntriesBySession(sessionId: string): LogEntry[] {
  return stmts.getLogEntriesBySession.all(sessionId) as LogEntry[];
}

// ---------- Session CRUD ----------

export function createSession(taskId: string): Session {
  const id = randomUUID();
  const now = new Date().toISOString();
  stmts.insertSession.run(id, taskId, now, now);
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, id);
  return stmts.getSession.get(id) as Session;
}

export function endSession(id: string): Session | undefined {
  const now = new Date().toISOString();
  db.prepare('UPDATE sessions SET ended_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
  return stmts.getSession.get(id) as Session | undefined;
}

export function updateSession(
  id: string,
  fields: Partial<Pick<Session, 'ended_at' | 'summary'>>
): Session | undefined {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (keys.length === 0) {
    return stmts.getSession.get(id) as Session | undefined;
  }

  const setClauses = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare(`UPDATE sessions SET ${setClauses} WHERE id = ?`).run(
    ...values,
    id
  );
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  return stmts.getSession.get(id) as Session | undefined;
}

export function getSessionsByTask(taskId: string): Session[] {
  return stmts.getSessionsByTask.all(taskId) as Session[];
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

export function deleteGroup(id: string): void {
  const group = db.prepare('SELECT is_default FROM groups WHERE id = ?').get(id) as { is_default: number } | undefined;
  if (!group || group.is_default) return; // Can't delete default group

  // Move tasks to default group
  const defaultGroup = db.prepare('SELECT id FROM groups WHERE is_default = 1').get() as { id: string };
  db.prepare('UPDATE tasks SET group_id = ? WHERE group_id = ?').run(defaultGroup.id, id);
  db.prepare('DELETE FROM groups WHERE id = ?').run(id);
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
      WHERE status = 'completed'
        AND ended_at >= ? AND ended_at < ?
        AND group_id = ?
      ORDER BY ended_at DESC
    `).all(startDate, endDate, groupId) as Task[];
  }
  return db.prepare(`
    SELECT * FROM tasks
    WHERE status = 'completed'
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

export function getSessionMinutesForTask(taskId: string): number {
  const rows = db.prepare(`
    SELECT started_at, ended_at FROM sessions
    WHERE task_id = ? AND ended_at IS NOT NULL
  `).all(taskId) as { started_at: string; ended_at: string }[];

  let totalMs = 0;
  for (const row of rows) {
    const start = new Date(row.started_at).getTime();
    const end = new Date(row.ended_at).getTime();
    if (end > start) totalMs += end - start;
  }
  return Math.round(totalMs / 60000);
}

// ---------- Sync Helpers ----------

type SyncTableName = 'groups' | 'tasks' | 'substeps' | 'sessions' | 'log_entries';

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

export function wipeSqliteData(): void {
  const txn = db.transaction(() => {
    db.exec('DELETE FROM log_entries');
    db.exec('DELETE FROM sessions');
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
