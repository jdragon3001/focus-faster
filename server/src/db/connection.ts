import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SCHEMA_SQL } from './schema.js';

let db: Database.Database;

export function initDatabase(dbPath: string): Database.Database {
  // Ensure the directory exists
  mkdirSync(dirname(dbPath), { recursive: true });

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  // Apply schema
  db.exec(SCHEMA_SQL);

  // Idempotent column-level migrations for existing DBs where
  // CREATE TABLE IF NOT EXISTS would be a no-op.
  applyColumnMigrations(db);

  return db;
}

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((r) => r.name === column);
}

function applyColumnMigrations(db: Database.Database): void {
  // sessions.last_heartbeat_at — added for presence-based session tracking.
  if (!hasColumn(db, 'sessions', 'last_heartbeat_at')) {
    db.exec('ALTER TABLE sessions ADD COLUMN last_heartbeat_at TEXT');
    // Backfill open sessions so the sweeper has something to work with.
    db.exec('UPDATE sessions SET last_heartbeat_at = started_at WHERE ended_at IS NULL AND last_heartbeat_at IS NULL');
  }
  // tasks.description — added for rich context on quick-complete tasks.
  if (!hasColumn(db, 'tasks', 'description')) {
    db.exec('ALTER TABLE tasks ADD COLUMN description TEXT');
  }

  // Always ensure the index exists — the SCHEMA_SQL CREATE TABLE includes
  // the column for fresh DBs, but the index is deferred here so existing DBs
  // that need the ALTER above don't fail on a missing-column reference.
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_open ON sessions(ended_at, last_heartbeat_at)');
}

export function getDb(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

export function closeDatabase(): void {
  if (db) {
    db.close();
  }
}
