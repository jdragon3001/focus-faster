import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { reportError } from './report-error';
import type { SubStep, LogEntry } from '../types';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

interface TaskDetailState {
  substeps: SubStep[];
  logEntries: LogEntry[];
  loading: boolean;
  currentDetailTaskId: string | null;

  fetchTaskDetail: (taskId: string) => Promise<void>;
  clear: () => void;

  createSubstep: (taskId: string, text: string) => Promise<void>;
  updateSubstep: (id: string, updates: Partial<Pick<SubStep, 'text' | 'completed' | 'completed_at' | 'sort_order'>>) => Promise<void>;
  deleteSubstep: (id: string) => Promise<void>;

  addLogEntry: (taskId: string, text: string) => Promise<LogEntry | null>;
  deleteLogEntry: (id: string) => Promise<void>;

  subscribeRealtime: (taskId: string) => () => void;
}

export const useTaskDetailStore = create<TaskDetailState>((set, get) => ({
  substeps: [],
  logEntries: [],
  loading: false,
  currentDetailTaskId: null,

  fetchTaskDetail: async (taskId) => {
    set({ loading: true, currentDetailTaskId: taskId });

    const [substepsRes, logsRes] = await Promise.all([
      supabase.from('substeps').select('*').eq('task_id', taskId).order('sort_order', { ascending: true }).limit(200),
      // Newest-first + limit, reversed below. Fetching ascending with a limit
      // silently hid the *newest* entries once a task passed 200 voice logs.
      supabase.from('log_entries').select('*').eq('task_id', taskId).order('created_at', { ascending: false }).limit(200),
    ]);

    // Clicking task A then B before A resolves would otherwise let A's response
    // overwrite B's, leaving the header and the timeline showing different tasks.
    if (get().currentDetailTaskId !== taskId) return;

    const substeps = substepsRes.data ?? [];
    const logEntries = (logsRes.data ?? []).slice().reverse();

    set({ substeps, logEntries, loading: false });
  },

  clear: () => set({ substeps: [], logEntries: [], currentDetailTaskId: null }),

  createSubstep: async (taskId, text) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const existing = get().substeps;
    const maxOrder = existing.length > 0 ? Math.max(...existing.map((s) => s.sort_order)) : 0;

    const { data, error } = await supabase
      .from('substeps')
      .insert({ user_id: user.id, task_id: taskId, text, sort_order: maxOrder + 1000 })
      .select()
      .single();

    if (reportError(error, 'add the sub-step')) return;
    if (data) {
      set((s) => ({ substeps: [...s.substeps, data] }));
    }
  },

  updateSubstep: async (id, updates) => {
    const { data, error } = await supabase
      .from('substeps')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (reportError(error, 'update the sub-step')) return;
    if (data) {
      set((s) => ({ substeps: s.substeps.map((ss) => ss.id === id ? data : ss) }));
    }
  },

  deleteSubstep: async (id) => {
    const { error } = await supabase.from('substeps').delete().eq('id', id);
    if (reportError(error, 'delete the sub-step')) return;
    {
      set((s) => ({ substeps: s.substeps.filter((ss) => ss.id !== id) }));
    }
  },

  addLogEntry: async (taskId, text) => {
    const trimmed = text.trim();
    if (!trimmed) return null;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const { data, error } = await supabase
      .from('log_entries')
      .insert({
        user_id: user.id,
        task_id: taskId,
        transcript: trimmed,
      })
      .select()
      .single();

    if (reportError(error, 'save the log entry')) return null;
    if (data) {
      set((s) => ({ logEntries: [...s.logEntries, data] }));
      return data;
    }
    return null;
  },

  deleteLogEntry: async (id) => {
    const { error } = await supabase.from('log_entries').delete().eq('id', id);
    if (reportError(error, 'delete the log entry')) return;
    {
      set((s) => ({ logEntries: s.logEntries.filter((le) => le.id !== id) }));
    }
  },

  subscribeRealtime: (taskId) => {
    const channel = supabase
      .channel(`task-detail-${taskId}`)
      .on<SubStep>(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'substeps', filter: `task_id=eq.${taskId}` },
        (payload: RealtimePostgresChangesPayload<SubStep>) => {
          if (payload.eventType === 'INSERT') {
            set((s) => {
              if (s.substeps.some((ss) => ss.id === payload.new.id)) return s;
              return { substeps: [...s.substeps, payload.new] };
            });
          } else if (payload.eventType === 'UPDATE') {
            set((s) => ({ substeps: s.substeps.map((ss) => ss.id === payload.new.id ? payload.new : ss) }));
          } else if (payload.eventType === 'DELETE' && payload.old?.id) {
            set((s) => ({ substeps: s.substeps.filter((ss) => ss.id !== payload.old!.id) }));
          }
        }
      )
      .on<LogEntry>(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'log_entries', filter: `task_id=eq.${taskId}` },
        (payload: RealtimePostgresChangesPayload<LogEntry>) => {
          if (payload.eventType === 'INSERT') {
            set((s) => {
              if (s.logEntries.some((le) => le.id === payload.new.id)) return s;
              return { logEntries: [...s.logEntries, payload.new] };
            });
          } else if (payload.eventType === 'UPDATE') {
            set((s) => ({ logEntries: s.logEntries.map((le) => le.id === payload.new.id ? payload.new : le) }));
          } else if (payload.eventType === 'DELETE' && payload.old?.id) {
            set((s) => ({ logEntries: s.logEntries.filter((le) => le.id !== payload.old!.id) }));
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  },
}));
