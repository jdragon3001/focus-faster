import { randomUUID } from 'crypto';
import { getSupabaseClient } from './supabase-client';
import { getSyncMode } from './mode';
import { sqliteToPostgres } from './schema-map';
import { getAuthUser } from './auth';
import {
  enqueueSyncEntry,
  dequeueSyncEntry,
  getPendingSyncEntries,
  incrementSyncRetry,
} from '../db';

type TableName = 'groups' | 'tasks' | 'substeps' | 'sessions' | 'log_entries';

export async function pushChange(
  table: TableName,
  rowId: string,
  operation: 'upsert' | 'delete',
  localRow?: Record<string, unknown>,
): Promise<void> {
  if (getSyncMode() !== 'synced') return;

  const client = getSupabaseClient();
  const user = await getAuthUser();
  if (!client || !user) return;

  if (operation === 'upsert' && localRow) {
    const pgRow = sqliteToPostgres(table, localRow, user.id);
    const { error } = await client.from(table).upsert(pgRow, { onConflict: 'id' });

    if (error) {
      enqueueSyncEntry({
        id: randomUUID(),
        table_name: table,
        row_id: rowId,
        operation,
        payload: JSON.stringify(pgRow),
      });
    }
  } else if (operation === 'delete') {
    const { error } = await client.from(table).delete().eq('id', rowId);

    if (error) {
      enqueueSyncEntry({
        id: randomUUID(),
        table_name: table,
        row_id: rowId,
        operation,
        payload: null,
      });
    }
  }
}

export async function processQueue(): Promise<void> {
  if (getSyncMode() !== 'synced') return;

  const client = getSupabaseClient();
  if (!client) return;

  const entries = getPendingSyncEntries();
  for (const entry of entries) {
    try {
      if (entry.operation === 'upsert' && entry.payload) {
        const pgRow = JSON.parse(entry.payload);
        const { error } = await client.from(entry.table_name).upsert(pgRow, { onConflict: 'id' });
        if (!error) {
          dequeueSyncEntry(entry.id);
        } else if (error.code?.startsWith('4')) {
          dequeueSyncEntry(entry.id);
        } else {
          incrementSyncRetry(entry.id);
        }
      } else if (entry.operation === 'delete') {
        const { error } = await client.from(entry.table_name).delete().eq('id', entry.row_id);
        if (!error || error.code === 'PGRST116') {
          dequeueSyncEntry(entry.id);
        } else {
          incrementSyncRetry(entry.id);
        }
      }
    } catch {
      incrementSyncRetry(entry.id);
    }
  }
}
