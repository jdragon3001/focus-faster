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
import { supabase } from '../../../src/lib/supabase';
import { useToastStore } from '../../../src/stores/toast';
import { makeSupabaseChain } from '../../mocks/supabase-chain';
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
  useToastStore.setState({ toasts: [] });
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

describe('fetchTaskDetail', () => {
  it('fetches log entries newest-first then reverses them, so the newest survive the 200-row cap', async () => {
    const oldest = makeLogEntry({ id: 'log1', created_at: '2024-01-01T09:00:00Z' });
    const middle = makeLogEntry({ id: 'log2', created_at: '2024-01-01T10:00:00Z' });
    const newest = makeLogEntry({ id: 'log3', created_at: '2024-01-01T11:00:00Z' });

    // The DB returns newest-first (order(..., {ascending:false}).limit(200)),
    // which is what protects the newest rows once a task exceeds the cap.
    const logsChain = makeSupabaseChain({ data: [newest, middle, oldest], error: null });
    const substepsChain = makeSupabaseChain({ data: [], error: null });
    vi.mocked(supabase.from).mockImplementation((table: string) =>
      (table === 'log_entries' ? logsChain : substepsChain) as ReturnType<typeof supabase.from>
    );

    await useTaskDetailStore.getState().fetchTaskDetail('t1');

    expect(useTaskDetailStore.getState().logEntries.map((e) => e.id)).toEqual(['log1', 'log2', 'log3']);
    expect(logsChain.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(logsChain.limit).toHaveBeenCalledWith(200);
  });

  it('discards a response for a task the user has since navigated away from', async () => {
    let releaseA: () => void = () => {};
    const gateA = new Promise<void>((resolve) => { releaseA = resolve; });

    let callCount = 0;
    vi.mocked(supabase.from).mockImplementation((table: string) => {
      const forTaskA = callCount < 2;
      callCount++;
      if (forTaskA) {
        const chain = makeSupabaseChain({ data: [], error: null });
        chain.then = (resolve: (v: { data: unknown; error: null }) => unknown) => {
          gateA.then(() => resolve({ data: [], error: null }));
        };
        return chain as ReturnType<typeof supabase.from>;
      }
      if (table === 'log_entries') {
        return makeSupabaseChain({ data: [makeLogEntry({ id: 'log-b' })], error: null }) as ReturnType<typeof supabase.from>;
      }
      return makeSupabaseChain({ data: [], error: null }) as ReturnType<typeof supabase.from>;
    });

    const taskAPromise = useTaskDetailStore.getState().fetchTaskDetail('taskA');
    await useTaskDetailStore.getState().fetchTaskDetail('taskB');

    expect(useTaskDetailStore.getState().currentDetailTaskId).toBe('taskB');

    releaseA();
    await taskAPromise;

    // taskA's late response must not overwrite taskB's already-applied state.
    expect(useTaskDetailStore.getState().currentDetailTaskId).toBe('taskB');
    expect(useTaskDetailStore.getState().logEntries.map((e) => e.id)).toEqual(['log-b']);
  });
});

describe('createSubstep', () => {
  it('appends the created sub-step on success', async () => {
    const created = makeSubstep({ id: 'new-ss', text: 'New step' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: created, error: null }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().createSubstep('t1', 'New step');

    expect(useTaskDetailStore.getState().substeps).toContainEqual(created);
  });

  it('surfaces an error toast and does not modify state when the insert fails', async () => {
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'RLS violation' } }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().createSubstep('t1', 'New step');

    expect(useTaskDetailStore.getState().substeps).toEqual([]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0].type).toBe('error');
  });
});

describe('updateSubstep', () => {
  it('replaces the sub-step on success', async () => {
    useTaskDetailStore.setState({ substeps: [makeSubstep({ id: 'ss1', text: 'Old' })] });
    const updated = makeSubstep({ id: 'ss1', text: 'New' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: updated, error: null }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().updateSubstep('ss1', { text: 'New' });

    expect(useTaskDetailStore.getState().substeps[0].text).toBe('New');
  });

  it('surfaces an error toast and leaves the sub-step untouched when the update fails', async () => {
    const original = makeSubstep({ id: 'ss1', text: 'Old' });
    useTaskDetailStore.setState({ substeps: [original] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'network error' } }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().updateSubstep('ss1', { text: 'New' });

    expect(useTaskDetailStore.getState().substeps[0]).toEqual(original);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('deleteSubstep', () => {
  it('removes the sub-step on success', async () => {
    useTaskDetailStore.setState({ substeps: [makeSubstep({ id: 'ss1' })] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: null }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().deleteSubstep('ss1');

    expect(useTaskDetailStore.getState().substeps).toEqual([]);
  });

  it('surfaces an error toast and keeps the sub-step when the delete fails', async () => {
    const ss = makeSubstep({ id: 'ss1' });
    useTaskDetailStore.setState({ substeps: [ss] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'forbidden' } }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().deleteSubstep('ss1');

    expect(useTaskDetailStore.getState().substeps).toEqual([ss]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('addLogEntry', () => {
  it('appends the log entry and returns it on success', async () => {
    const created = makeLogEntry({ id: 'log-new', transcript: 'hello' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: created, error: null }) as ReturnType<typeof supabase.from>);

    const result = await useTaskDetailStore.getState().addLogEntry('t1', 'hello');

    expect(result).toEqual(created);
    expect(useTaskDetailStore.getState().logEntries).toContainEqual(created);
  });

  it('returns null without calling supabase for blank text', async () => {
    const result = await useTaskDetailStore.getState().addLogEntry('t1', '   ');

    expect(result).toBeNull();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('surfaces an error toast and returns null when the insert fails', async () => {
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'down' } }) as ReturnType<typeof supabase.from>);

    const result = await useTaskDetailStore.getState().addLogEntry('t1', 'hello');

    expect(result).toBeNull();
    expect(useTaskDetailStore.getState().logEntries).toEqual([]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('deleteLogEntry', () => {
  it('removes the log entry on success', async () => {
    useTaskDetailStore.setState({ logEntries: [makeLogEntry({ id: 'log1' })] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: null }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().deleteLogEntry('log1');

    expect(useTaskDetailStore.getState().logEntries).toEqual([]);
  });

  it('surfaces an error toast and keeps the log entry when the delete fails', async () => {
    const entry = makeLogEntry({ id: 'log1' });
    useTaskDetailStore.setState({ logEntries: [entry] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'forbidden' } }) as ReturnType<typeof supabase.from>);

    await useTaskDetailStore.getState().deleteLogEntry('log1');

    expect(useTaskDetailStore.getState().logEntries).toEqual([entry]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});
