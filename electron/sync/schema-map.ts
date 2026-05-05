type TableName = 'groups' | 'tasks' | 'substeps' | 'sessions' | 'log_entries';

interface SqliteRow {
  [key: string]: unknown;
}

interface PostgresRow {
  [key: string]: unknown;
}

export function sqliteToPostgres(table: TableName, row: SqliteRow, userId: string): PostgresRow {
  const pg: PostgresRow = { ...row, user_id: userId };

  if (table === 'groups' || table === 'substeps') {
    if ('order' in pg) {
      pg.sort_order = pg.order;
      delete pg.order;
    }
  }

  if (table === 'groups') {
    if ('is_default' in pg) {
      pg.is_default = pg.is_default === 1 || pg.is_default === true;
    }
  }

  if (table === 'substeps') {
    if ('completed' in pg) {
      pg.completed = pg.completed === 1 || pg.completed === true;
    }
  }

  return pg;
}

export function postgresToSqlite(table: TableName, row: PostgresRow): SqliteRow {
  const sqlite: SqliteRow = { ...row };

  delete sqlite.user_id;

  if (table === 'groups' || table === 'substeps') {
    if ('sort_order' in sqlite) {
      sqlite.order = sqlite.sort_order;
      delete sqlite.sort_order;
    }
  }

  if (table === 'groups') {
    if ('is_default' in sqlite) {
      sqlite.is_default = sqlite.is_default === true ? 1 : 0;
    }
  }

  if (table === 'substeps') {
    if ('completed' in sqlite) {
      sqlite.completed = sqlite.completed === true ? 1 : 0;
    }
  }

  return sqlite;
}

export const SYNC_TABLE_ORDER: TableName[] = [
  'groups',
  'tasks',
  'substeps',
  'sessions',
  'log_entries',
];
