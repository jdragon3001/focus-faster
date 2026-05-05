import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      single: vi.fn().mockResolvedValue({ data: null, error: null }),
    }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }),
    },
    channel: vi.fn().mockReturnValue({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() }),
    removeChannel: vi.fn(),
  },
}));

import { useTaskDetailStore } from '../../../src/stores/task-detail';
import type { SubStep, Session, LogEntry } from '../../../src/types';

const makeSubstep = (overrides: Partial<SubStep> = {}): SubStep => ({
  id: 'ss1',
  user_id: 'u1',
  task_id: 't1',
  text: 'Do something',
  completed: false,
  completed_at: null,
  sort_order: 1000,
  created_at: '2024-01-01T00:00:00Z',
  ...overrides,
});

const makeSession = (overrides: Partial<Session> = {}): Session => ({
  id: 'ses1',
  user_id: 'u1',
  task_id: 't1',
  started_at: '2024-01-01T10:00:00Z',
  ended_at: null,
  last_heartbeat_at: '2024-01-01T10:00:00Z',
  summary: null,
  ...overrides,
});

const makeLogEntry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  id: 'log1',
  user_id: 'u1',
  task_id: 't1',
  session_id: 'ses1',
  transcript: 'raw transcript',
  cleaned_text: null,
  created_at: '2024-01-01T10:01:00Z',
  ...overrides,
});

beforeEach(() => {
  useTaskDetailStore.setState({
    substeps: [],
    sessions: [],
    logEntries: [],
    activeSession: null,
    loading: false,
    currentDetailTaskId: null,
  });
  vi.clearAllMocks();
});

describe('clear', () => {
  it('resets all state to empty defaults', () => {
    useTaskDetailStore.setState({
      substeps: [makeSubstep()],
      sessions: [makeSession()],
      logEntries: [makeLogEntry()],
      activeSession: makeSession(),
      currentDetailTaskId: 't1',
    });

    useTaskDetailStore.getState().clear();

    const s = useTaskDetailStore.getState();
    expect(s.substeps).toEqual([]);
    expect(s.sessions).toEqual([]);
    expect(s.logEntries).toEqual([]);
    expect(s.activeSession).toBeNull();
    expect(s.currentDetailTaskId).toBeNull();
  });
});

describe('substep state mutations (Realtime simulation)', () => {
  it('appending a substep', () => {
    const ss = makeSubstep({ id: 'new-ss' });
    useTaskDetailStore.setState((s) => ({ substeps: [...s.substeps, ss] }));
    expect(useTaskDetailStore.getState().substeps).toContainEqual(ss);
  });

  it('updating a substep replaces it', () => {
    const original = makeSubstep({ id: 'ss1', text: 'Old text' });
    useTaskDetailStore.setState({ substeps: [original] });

    useTaskDetailStore.setState((s) => ({
      substeps: s.substeps.map((ss) => ss.id === 'ss1' ? { ...ss, text: 'Updated text', completed: true } : ss),
    }));

    const ss = useTaskDetailStore.getState().substeps.find((s) => s.id === 'ss1');
    expect(ss?.text).toBe('Updated text');
    expect(ss?.completed).toBe(true);
  });

  it('deleting a substep removes it', () => {
    useTaskDetailStore.setState({ substeps: [makeSubstep({ id: 'ss1' }), makeSubstep({ id: 'ss2' })] });

    useTaskDetailStore.setState((s) => ({
      substeps: s.substeps.filter((ss) => ss.id !== 'ss1'),
    }));

    expect(useTaskDetailStore.getState().substeps.map((s) => s.id)).toEqual(['ss2']);
  });
});

describe('session state mutations', () => {
  it('starting a session sets activeSession', () => {
    const session = makeSession({ id: 'ses-new' });
    useTaskDetailStore.setState((s) => ({
      sessions: [...s.sessions, session],
      activeSession: session,
    }));

    const s = useTaskDetailStore.getState();
    expect(s.sessions).toContainEqual(session);
    expect(s.activeSession).toEqual(session);
  });

  it('ending a session clears activeSession when it matches', () => {
    const active = makeSession({ id: 'ses1', ended_at: null });
    useTaskDetailStore.setState({ sessions: [active], activeSession: active });

    const ended = { ...active, ended_at: '2024-01-01T11:00:00Z' };
    useTaskDetailStore.setState((s) => ({
      sessions: s.sessions.map((ses) => ses.id === 'ses1' ? ended : ses),
      activeSession: s.activeSession?.id === 'ses1' ? null : s.activeSession,
    }));

    expect(useTaskDetailStore.getState().sessions[0].ended_at).toBe('2024-01-01T11:00:00Z');
    expect(useTaskDetailStore.getState().activeSession).toBeNull();
  });

  it('ending a different session does not clear activeSession', () => {
    const ses1 = makeSession({ id: 'ses1' });
    const ses2 = makeSession({ id: 'ses2', ended_at: null });
    useTaskDetailStore.setState({ sessions: [ses1, ses2], activeSession: ses2 });

    const endedSes1 = { ...ses1, ended_at: '2024-01-01T11:00:00Z' };
    useTaskDetailStore.setState((s) => ({
      sessions: s.sessions.map((ses) => ses.id === 'ses1' ? endedSes1 : ses),
      activeSession: s.activeSession?.id === 'ses1' ? null : s.activeSession,
    }));

    expect(useTaskDetailStore.getState().activeSession?.id).toBe('ses2');
  });
});

describe('log entry state mutations', () => {
  it('appending a log entry', () => {
    const entry = makeLogEntry({ id: 'log-new' });
    useTaskDetailStore.setState((s) => ({ logEntries: [...s.logEntries, entry] }));
    expect(useTaskDetailStore.getState().logEntries).toContainEqual(entry);
  });

  it('updating a log entry replaces it', () => {
    const original = makeLogEntry({ id: 'log1', transcript: 'old' });
    useTaskDetailStore.setState({ logEntries: [original] });

    useTaskDetailStore.setState((s) => ({
      logEntries: s.logEntries.map((le) => le.id === 'log1' ? { ...le, transcript: 'updated' } : le),
    }));

    expect(useTaskDetailStore.getState().logEntries.find((e) => e.id === 'log1')?.transcript).toBe('updated');
  });

  it('deleting a log entry removes it', () => {
    useTaskDetailStore.setState({
      logEntries: [makeLogEntry({ id: 'log1' }), makeLogEntry({ id: 'log2' })],
    });

    useTaskDetailStore.setState((s) => ({
      logEntries: s.logEntries.filter((e) => e.id !== 'log1'),
    }));

    expect(useTaskDetailStore.getState().logEntries.map((e) => e.id)).toEqual(['log2']);
  });

  it('setting cleaned_text on a specific entry', () => {
    const entry = makeLogEntry({ id: 'log1', cleaned_text: null });
    useTaskDetailStore.setState({ logEntries: [entry] });

    useTaskDetailStore.setState((s) => ({
      logEntries: s.logEntries.map((le) => le.id === 'log1' ? { ...le, cleaned_text: 'Cleaned up text' } : le),
    }));

    expect(useTaskDetailStore.getState().logEntries.find((e) => e.id === 'log1')?.cleaned_text).toBe('Cleaned up text');
  });

  it('setting cleaned_text does not affect other entries', () => {
    const entry1 = makeLogEntry({ id: 'log1', cleaned_text: null });
    const entry2 = makeLogEntry({ id: 'log2', cleaned_text: 'already clean' });
    useTaskDetailStore.setState({ logEntries: [entry1, entry2] });

    useTaskDetailStore.setState((s) => ({
      logEntries: s.logEntries.map((le) => le.id === 'log1' ? { ...le, cleaned_text: 'New clean' } : le),
    }));

    expect(useTaskDetailStore.getState().logEntries.find((e) => e.id === 'log2')?.cleaned_text).toBe('already clean');
  });
});

describe('subscribeRealtime', () => {
  it('returns an unsubscribe function', () => {
    const unsubscribe = useTaskDetailStore.getState().subscribeRealtime('t1');
    expect(typeof unsubscribe).toBe('function');
    unsubscribe();
  });
});
