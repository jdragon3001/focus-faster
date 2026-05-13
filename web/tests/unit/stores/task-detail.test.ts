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
import type { SubStep, LogEntry } from '../../../src/types';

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

const makeLogEntry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  id: 'log1',
  user_id: 'u1',
  task_id: 't1',
  transcript: 'raw transcript',
  cleaned_text: null,
  created_at: '2024-01-01T10:01:00Z',
  ...overrides,
});

beforeEach(() => {
  useTaskDetailStore.setState({
    substeps: [],
    logEntries: [],
    loading: false,
    currentDetailTaskId: null,
  });
  vi.clearAllMocks();
});

describe('clear', () => {
  it('resets all state to empty defaults', () => {
    useTaskDetailStore.setState({
      substeps: [makeSubstep()],
      logEntries: [makeLogEntry()],
      currentDetailTaskId: 't1',
    });

    useTaskDetailStore.getState().clear();

    const s = useTaskDetailStore.getState();
    expect(s.substeps).toEqual([]);
    expect(s.logEntries).toEqual([]);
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
