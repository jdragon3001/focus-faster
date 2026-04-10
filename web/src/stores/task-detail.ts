import { create } from 'zustand';
import { api } from '../lib/api';
import type { SubStep, Session, LogEntry } from '../types';

interface TaskDetailState {
  substeps: SubStep[];
  sessions: Session[];
  logEntries: LogEntry[];
  activeSession: Session | null;
  loading: boolean;

  fetchTaskDetail: (taskId: string) => Promise<void>;
  clear: () => void;

  // Substeps
  createSubstep: (taskId: string, text: string) => Promise<void>;
  updateSubstep: (id: string, updates: Partial<Pick<SubStep, 'text' | 'completed' | 'completed_at' | 'order'>>) => Promise<void>;
  deleteSubstep: (id: string) => Promise<void>;

  // Sessions
  startSession: (taskId: string) => Promise<Session | null>;
  endSession: (id: string) => Promise<void>;

  // Log entries
  addLogEntry: (taskId: string, text: string) => Promise<LogEntry | null>;
  ensureSession: (taskId: string) => Promise<Session | null>;
  deleteLogEntry: (id: string) => Promise<void>;

  // SSE handlers
  handleSubstepCreated: (data: { taskId: string; substep: SubStep }) => void;
  handleSubstepUpdated: (data: { taskId: string; substep: SubStep }) => void;
  handleSubstepDeleted: (data: { taskId: string; substepId: string }) => void;
  handleSessionStarted: (data: { taskId: string; session: Session }) => void;
  handleSessionEnded: (data: { taskId: string; session: Session }) => void;
  handleSessionSummary: (data: { taskId: string; session: Session }) => void;
  handleLogEntryCreated: (data: { taskId: string; entry: LogEntry }) => void;
  handleLogEntryUpdated: (data: { taskId: string; entry: LogEntry }) => void;
  handleLogEntryDeleted: (data: { taskId: string; entryId: string }) => void;
  handleTranscriptAnalyzed: (data: { taskId: string; entryId: string; cleaned_text: string }) => void;
}

export const useTaskDetailStore = create<TaskDetailState>((set, get) => ({
  substeps: [],
  sessions: [],
  logEntries: [],
  activeSession: null,
  loading: false,

  fetchTaskDetail: async (taskId) => {
    set({ loading: true });
    const [substepsRes, sessionsRes, logsRes] = await Promise.all([
      api.get<SubStep[]>(`/tasks/${taskId}/substeps?limit=200`),
      api.get<Session[]>(`/tasks/${taskId}/sessions?limit=200`),
      api.get<LogEntry[]>(`/tasks/${taskId}/logs?limit=200`),
    ]);

    const substeps = substepsRes.success && substepsRes.data ? substepsRes.data : [];
    const sessions = sessionsRes.success && sessionsRes.data ? sessionsRes.data : [];
    const logEntries = logsRes.success && logsRes.data ? logsRes.data : [];
    const activeSession = sessions.find((s) => !s.ended_at) ?? null;

    set({ substeps, sessions, logEntries, activeSession, loading: false });
  },

  clear: () => set({ substeps: [], sessions: [], logEntries: [], activeSession: null }),

  createSubstep: async (taskId, text) => {
    const res = await api.post<SubStep>(`/tasks/${taskId}/substeps`, { text });
    if (res.success && res.data) {
      set((s) => ({ substeps: [...s.substeps, res.data!] }));
    }
  },

  updateSubstep: async (id, updates) => {
    const res = await api.patch<SubStep>(`/substeps/${id}`, updates);
    if (res.success && res.data) {
      set((s) => ({ substeps: s.substeps.map((ss) => ss.id === id ? res.data! : ss) }));
    }
  },

  deleteSubstep: async (id) => {
    const res = await api.delete(`/substeps/${id}`);
    if (res.success) {
      set((s) => ({ substeps: s.substeps.filter((ss) => ss.id !== id) }));
    }
  },

  startSession: async (taskId) => {
    const res = await api.post<Session>(`/tasks/${taskId}/sessions`);
    if (res.success && res.data) {
      set((s) => ({ sessions: [...s.sessions, res.data!], activeSession: res.data! }));
      return res.data;
    }
    return null;
  },

  endSession: async (id) => {
    const res = await api.post<Session>(`/sessions/${id}/end`);
    if (res.success) {
      set((s) => ({
        sessions: s.sessions.map((ses) => ses.id === id ? { ...ses, ended_at: new Date().toISOString() } : ses),
        activeSession: s.activeSession?.id === id ? null : s.activeSession,
      }));
    }
  },

  ensureSession: async (taskId) => {
    // Sessions are now presence-based — started explicitly when TaskDetail
    // mounts for an active task. This just returns the current one if present,
    // and as a safety net, starts one if somehow missing.
    const existing = get().activeSession;
    if (existing) return existing;
    return get().startSession(taskId);
  },

  addLogEntry: async (taskId, text) => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const session = await get().ensureSession(taskId);
    if (!session) return null;
    const res = await api.post<LogEntry>(`/tasks/${taskId}/logs`, {
      session_id: session.id,
      transcript: trimmed,
    });
    if (res.success && res.data) {
      set((s) => ({ logEntries: [...s.logEntries, res.data!] }));
      return res.data;
    }
    return null;
  },

  deleteLogEntry: async (id) => {
    const res = await api.delete(`/logs/${id}`);
    if (res.success) {
      set((s) => ({ logEntries: s.logEntries.filter((le) => le.id !== id) }));
    }
  },

  // SSE handlers
  handleSubstepCreated: ({ substep }) => set((s) => ({ substeps: [...s.substeps, substep] })),
  handleSubstepUpdated: ({ substep }) => set((s) => ({ substeps: s.substeps.map((ss) => ss.id === substep.id ? substep : ss) })),
  handleSubstepDeleted: ({ substepId }) => set((s) => ({ substeps: s.substeps.filter((ss) => ss.id !== substepId) })),
  handleSessionStarted: ({ session }) => set((s) => ({ sessions: [...s.sessions, session], activeSession: session })),
  handleSessionEnded: ({ session }) => set((s) => ({
    sessions: s.sessions.map((ses) => ses.id === session.id ? session : ses),
    activeSession: s.activeSession?.id === session.id ? null : s.activeSession,
  })),
  handleSessionSummary: ({ session }) => set((s) => ({
    sessions: s.sessions.map((ses) => ses.id === session.id ? session : ses),
  })),
  handleLogEntryCreated: ({ entry }) => set((s) => ({
    // Deduplicate: if an optimistic insert already added this entry (same id),
    // replace it rather than appending a duplicate. This handles the race where
    // LogComposer inserts from the HTTP response and the SSE event arrives later.
    logEntries: s.logEntries.some((le) => le.id === entry.id)
      ? s.logEntries.map((le) => le.id === entry.id ? entry : le)
      : [...s.logEntries, entry],
  })),
  handleLogEntryUpdated: ({ entry }) => set((s) => ({ logEntries: s.logEntries.map((le) => le.id === entry.id ? entry : le) })),
  handleLogEntryDeleted: ({ entryId }) => set((s) => ({ logEntries: s.logEntries.filter((le) => le.id !== entryId) })),
  handleTranscriptAnalyzed: ({ entryId, cleaned_text }) => set((s) => ({
    logEntries: s.logEntries.map((le) => le.id === entryId ? { ...le, cleaned_text } : le),
  })),
}));
