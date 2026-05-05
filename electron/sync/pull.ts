import { getSupabaseClient } from './supabase-client';
import { getSyncMode } from './mode';
import { postgresToSqlite, SYNC_TABLE_ORDER } from './schema-map';
import { upsertFromRemote, getSyncMeta, setSyncMeta } from '../db';
import { broadcastState } from '../state';

type TableName = 'groups' | 'tasks' | 'substeps' | 'sessions' | 'log_entries';

export async function pullAll(): Promise<void> {
  if (getSyncMode() !== 'synced') return;

  const client = getSupabaseClient();
  if (!client) return;

  for (const table of SYNC_TABLE_ORDER) {
    await pullTable(table);
  }

  broadcastState();
}

export async function pullTable(table: TableName): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const lastPulledAt = getSyncMeta(table);

  let query = client
    .from(table)
    .select('*')
    .order('updated_at', { ascending: true })
    .limit(1000);

  if (lastPulledAt) {
    query = query.gt('updated_at', lastPulledAt);
  }

  const { data, error } = await query;

  if (error || !data || data.length === 0) return;

  let maxUpdatedAt = lastPulledAt;
  for (const pgRow of data) {
    const sqliteRow = postgresToSqlite(table, pgRow as Record<string, unknown>);
    upsertFromRemote(table, sqliteRow);

    const rowUpdatedAt = (pgRow as Record<string, unknown>).updated_at as string;
    if (!maxUpdatedAt || rowUpdatedAt > maxUpdatedAt) {
      maxUpdatedAt = rowUpdatedAt;
    }
  }

  if (maxUpdatedAt) {
    setSyncMeta(table, maxUpdatedAt);
  }
}
