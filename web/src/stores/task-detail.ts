import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import type { SubStep, Session, LogEntry } from '../types';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

interface TaskDetailState {
  substeps: SubStep[];
  sessions: Session[];
  logEntries: LogEntry[];
  activeSession: Session | null;
  loading: boolean;
  currentDetailTaskId: string | null;

  fetchTaskDetail: (taskId: string) => Promise<void>;
  clear: () => void;

  createSubstep: (taskId: string, text: string) => Promise<void>;
  updateSubstep: (id: string, updates: Partial<Pick<SubStep, 'text' | 'completed' | 'completed_at' | 'sort_order'>>) => Promise<void>;
  deleteSubstep: (id: string) => Promise<void>;

  startSession: (taskId: string) => Promise<Session | null>;
  endSession: (id: string) => Promise<void>;
  heartbeatSession: (id: string) => Promise<void>;

  addLogEntry: (taskId: string, text: string) => Promise<LogEntry | null>;
  ensureSession: (taskId: string) => Promise<Session | null>;
  deleteLogEntry: (id: string) => Promise<void>;

  subscribeRealtime: (taskId: string) => () => void;
}

export const useTaskDetailStore = create<TaskDetailState>((set, get) => ({
  substeps: [],
  sessions: [],
  logEntries: [],
  activeSession: null,
  loading: false,
  currentDetailTaskId: null,

  fetchTaskDetail: async (taskId) => {
    set({ loading: true, currentDetailTaskId: taskId });

    const [substepsRes, sessionsRes, logsRes] = await Promise.all([
      supabase.from('substeps').select('*').eq('task_id', taskId).order('sort_order', { ascending: true }).limit(200),
      supabase.from('sessions').select('*').eq('task_id', taskId).order('started_at', { ascending: true }).limit(200),
      supabase.from('log_entries').select('*').eq('task_id', taskId).order('created_at', { ascending: true }).limit(200),
    ]);

    const substeps = substepsRes.data ?? [];
    const sessions = sessionsRes.data ?? [];
    const logEntries = logsRes.data ?? [];
    const activeSession = sessions.find((s) => !s.ended_at) ?? null;

    set({ substeps, sessions, logEntries, activeSession, loading: false });
  },

  clear: () => set({ substeps: [], sessions: [], logEntries: [], activeSession: null, currentDetailTaskId: null }),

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

    if (!error && data) {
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

    if (!error && data) {
      set((s) => ({ substeps: s.substeps.map((ss) => ss.id === id ? data : ss) }));
    }
  },

  deleteSubstep: async (id) => {
    const { error } = await supabase.from('substeps').delete().eq('id', id);
    if (!error) {
      set((s) => ({ substeps: s.substeps.filter((ss) => ss.id !== id) }));
    }
  },

  startSession: async (taskId) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from('sessions')
      .insert({ user_id: user.id, task_id: taskId, started_at: now, last_heartbeat_at: now })
      .select()
      .single();

    if (!error && data) {
      set((s) => ({ sessions: [...s.sessions, data], activeSession: data }));
      return data;
    }
    return null;
  },

  endSession: async (id) => {
    const now = new Date().toISOString();
    const { data } = await supabase
      .from('sessions')
      .update({ ended_at: now })
      .eq('id', id)
      .select()
      .single();

    if (data) {
      set((s) => ({
        sessions: s.sessions.map((ses) => ses.id === id ? data : ses),
        activeSession: s.activeSession?.id === id ? null : s.activeSession,
      }));
    }
  },

  heartbeatSession: async (id) => {
    const now = new Date().toISOString();
    await supabase
      .from('sessions')
      .update({ last_heartbeat_at: now })
      .eq('id', id);
  },

  ensureSession: async (taskId) => {
    const existing = get().activeSession;
    if (existing) return existing;
    return get().startSession(taskId);
  },

  addLogEntry: async (taskId, text) => {
    const trimmed = text.trim();
    if (!trimmed) return null;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const session = await get().ensureSession(taskId);
    if (!session) return null;

    const { data, error } = await supabase
      .from('log_entries')
      .insert({
        user_id: user.id,
        task_id: taskId,
        session_id: session.id,
        transcript: trimmed,
      })
      .select()
      .single();

    if (!error && data) {
      set((s) => ({ logEntries: [...s.logEntries, data] }));
      return data;
    }
    return null;
  },

  deleteLogEntry: async (id) => {
    const { error } = await supabase.from('log_entries').delete().eq('id', id);
    if (!error) {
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
      .on<Session>(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sessions', filter: `task_id=eq.${taskId}` },
        (payload: RealtimePostgresChangesPayload<Session>) => {
          if (payload.eventType === 'INSERT') {
            const session = payload.new;
            set((s) => {
              if (s.sessions.some((ses) => ses.id === session.id)) return s;
              return {
                sessions: [...s.sessions, session],
                activeSession: !session.ended_at ? session : s.activeSession,
              };
            });
          } else if (payload.eventType === 'UPDATE') {
            const session = payload.new;
            set((s) => ({
              sessions: s.sessions.map((ses) => ses.id === session.id ? session : ses),
              activeSession: s.activeSession?.id === session.id
                ? (session.ended_at ? null : session)
                : s.activeSession,
            }));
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
