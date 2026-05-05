import { getSupabaseClient } from './supabase-client';
import { getSyncMode } from './mode';
import { sqliteToPostgres, SYNC_TABLE_ORDER } from './schema-map';
import { getAllRows, setSyncMeta } from '../db';
import { getAuthUser } from './auth';

export async function uploadExistingData(): Promise<{ uploaded: number; error: string | null }> {
  if (getSyncMode() !== 'synced') {
    return { uploaded: 0, error: 'Not in synced mode' };
  }

  const client = getSupabaseClient();
  const user = await getAuthUser();
  if (!client || !user) {
    return { uploaded: 0, error: 'Not authenticated' };
  }

  let totalUploaded = 0;

  // Check if user already has data on Supabase (beyond default group)
  const { count } = await client
    .from('tasks')
    .select('id', { count: 'exact', head: true });

  if (count && count > 0) {
    return { uploaded: 0, error: 'Remote account already has data. Pull instead.' };
  }

  // Get remote default group (created by auth trigger)
  const { data: remoteGroups } = await client
    .from('groups')
    .select('id, name, is_default');

  const remoteDefaultGroup = remoteGroups?.find((g) => g.is_default);

  for (const table of SYNC_TABLE_ORDER) {
    const localRows = getAllRows(table);
    if (localRows.length === 0) continue;

    const BATCH_SIZE = 100;
    for (let i = 0; i < localRows.length; i += BATCH_SIZE) {
      const batch = localRows.slice(i, i + BATCH_SIZE);
      const pgRows = batch.map((row) => {
        const pgRow = sqliteToPostgres(table, row, user.id);

        // Handle default group mapping: skip uploading local default group,
        // remap task group_id references to remote default group
        if (table === 'groups' && pgRow.is_default && remoteDefaultGroup) {
          return null; // skip — remote already has it
        }
        if (table === 'tasks' && remoteDefaultGroup) {
          // Find local default group to check if this task references it
          const localGroups = getAllRows('groups');
          const localDefault = localGroups.find((g) => g.is_default === 1 || g.is_default === true);
          if (localDefault && pgRow.group_id === localDefault.id) {
            pgRow.group_id = remoteDefaultGroup.id;
          }
        }

        return pgRow;
      }).filter((r): r is Record<string, unknown> => r !== null);

      if (pgRows.length === 0) continue;

      const { error } = await client.from(table).upsert(pgRows, { onConflict: 'id' });
      if (error) {
        console.error(`[upload] Failed to upload ${table} batch:`, error);
        return { uploaded: totalUploaded, error: `Failed to upload ${table}: ${error.message}` };
      }
      totalUploaded += pgRows.length;
    }
  }

  // Set sync cursors to now
  const now = new Date().toISOString();
  for (const table of SYNC_TABLE_ORDER) {
    setSyncMeta(table, now);
  }

  return { uploaded: totalUploaded, error: null };
}
