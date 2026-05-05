import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabase-client';
import { postgresToSqlite } from './schema-map';
import { upsertFromRemote, deleteRowById } from '../db';
import { broadcastState } from '../state';
import { BrowserWindow } from 'electron';

type TableName = 'groups' | 'tasks' | 'substeps' | 'sessions' | 'log_entries';

let channel: RealtimeChannel | null = null;
const TABLES: TableName[] = ['groups', 'tasks', 'substeps', 'sessions', 'log_entries'];

function broadcastDataChanged(type: string, taskId?: string): void {
  const payload = { type, taskId };
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('data-changed', payload);
      }
    } catch {
      // window destroyed mid-iteration
    }
  }
}

export function subscribeToChanges(userId: string): void {
  const client = getSupabaseClient();
  if (!client) return;

  unsubscribe();

  channel = client.channel('electron-sync');

  for (const table of TABLES) {
    channel.on(
      'postgres_changes' as 'system',
      { event: '*', schema: 'public', table, filter: `user_id=eq.${userId}` } as Record<string, string>,
      (payload: { eventType: string; new?: Record<string, unknown>; old?: Record<string, unknown> }) => {
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          if (payload.new) {
            const sqliteRow = postgresToSqlite(table, payload.new);
            upsertFromRemote(table, sqliteRow);
            broadcastState();
            broadcastDataChanged(table, (payload.new.task_id ?? payload.new.id) as string);
          }
        } else if (payload.eventType === 'DELETE') {
          if (payload.old?.id) {
            deleteRowById(table, payload.old.id as string);
            broadcastState();
            broadcastDataChanged(table, (payload.old.task_id ?? payload.old.id) as string);
          }
        }
      }
    );
  }

  channel.subscribe();
}

export function unsubscribe(): void {
  if (channel) {
    const client = getSupabaseClient();
    if (client) {
      client.removeChannel(channel);
    }
    channel = null;
  }
}
