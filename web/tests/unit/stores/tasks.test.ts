import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: null }),
    }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    channel: vi.fn().mockReturnValue({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() }),
    removeChannel: vi.fn(),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

import { useTasksStore } from '../../../src/stores/tasks';
import { supabase } from '../../../src/lib/supabase';
import { useToastStore } from '../../../src/stores/toast';
import { makeSupabaseChain } from '../../mocks/supabase-chain';
import type { Task, Group } from '../../../src/types';

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 't1',
  user_id: 'u1',
  group_id: 'g1',
  title: 'Test task',
  description: null,
  created_at: '2024-01-01T00:00:00Z',
  ended_at: null,
  ...overrides,
});

const makeGroup = (overrides: Partial<Group> = {}): Group => ({
  id: 'g1',
  user_id: 'u1',
  name: 'Default',
  color: null,
  sort_order: 1000,
  is_default: true,
  created_at: '2024-01-01T00:00:00Z',
  ...overrides,
});

beforeEach(() => {
  useTasksStore.setState({
    tasks: [],
    groups: [],
    activeGroupId: null,
    completionFilter: 'incomplete',
    searchQuery: '',
    totalCount: 0,
    page: 1,
    loading: false,
  });
  useToastStore.setState({ toasts: [] });
  vi.clearAllMocks();
});

describe('initial state', () => {
  it('has empty tasks, groups, and default completionFilter', () => {
    const s = useTasksStore.getState();
    expect(s.tasks).toEqual([]);
    expect(s.groups).toEqual([]);
    expect(s.completionFilter).toBe('incomplete');
  });
});

describe('setCompletionFilter', () => {
  it('updates completionFilter', () => {
    useTasksStore.getState().setCompletionFilter('completed');
    expect(useTasksStore.getState().completionFilter).toBe('completed');
  });
});

describe('setSearchQuery', () => {
  it('updates searchQuery', () => {
    useTasksStore.getState().setSearchQuery('my search');
    expect(useTasksStore.getState().searchQuery).toBe('my search');
  });
});

describe('direct state mutations via setState (Realtime simulation)', () => {
  it('inserting a task prepends it', () => {
    const existing = makeTask({ id: 'old' });
    useTasksStore.setState({ tasks: [existing] });

    const newTask = makeTask({ id: 'new' });
    useTasksStore.setState((s) => ({ tasks: [newTask, ...s.tasks] }));

    expect(useTasksStore.getState().tasks[0].id).toBe('new');
    expect(useTasksStore.getState().tasks[1].id).toBe('old');
  });

  it('updating a task replaces it in-place', () => {
    const t1 = makeTask({ id: 't1', title: 'Old title' });
    const t2 = makeTask({ id: 't2' });
    useTasksStore.setState({ tasks: [t1, t2] });

    useTasksStore.setState((s) => ({
      tasks: s.tasks.map((t) => t.id === 't1' ? { ...t, title: 'New title' } : t),
    }));

    expect(useTasksStore.getState().tasks.find((t) => t.id === 't1')?.title).toBe('New title');
    expect(useTasksStore.getState().tasks).toHaveLength(2);
  });

  it('deleting a task removes it from the list', () => {
    const t1 = makeTask({ id: 't1' });
    const t2 = makeTask({ id: 't2' });
    useTasksStore.setState({ tasks: [t1, t2] });

    useTasksStore.setState((s) => ({
      tasks: s.tasks.filter((t) => t.id !== 't1'),
    }));

    expect(useTasksStore.getState().tasks.map((t) => t.id)).toEqual(['t2']);
  });
});

describe('group state mutations', () => {
  it('adding a group appends it', () => {
    const g1 = makeGroup({ id: 'g1' });
    useTasksStore.setState({ groups: [g1] });

    const g2 = makeGroup({ id: 'g2', name: 'Work', is_default: false });
    useTasksStore.setState((s) => ({ groups: [...s.groups, g2] }));

    expect(useTasksStore.getState().groups).toHaveLength(2);
  });

  it('updating a group replaces it in-place', () => {
    const g1 = makeGroup({ id: 'g1', name: 'Old Name' });
    useTasksStore.setState({ groups: [g1] });

    useTasksStore.setState((s) => ({
      groups: s.groups.map((g) => g.id === 'g1' ? { ...g, name: 'New Name' } : g),
    }));

    expect(useTasksStore.getState().groups[0].name).toBe('New Name');
  });

  it('deleting a group clears activeGroupId if it was the active group', () => {
    const g1 = makeGroup({ id: 'g1' });
    const g2 = makeGroup({ id: 'g2', name: 'Work', is_default: false });
    useTasksStore.setState({ groups: [g1, g2], activeGroupId: 'g2' });

    useTasksStore.setState((s) => ({
      groups: s.groups.filter((g) => g.id !== 'g2'),
      activeGroupId: s.activeGroupId === 'g2' ? null : s.activeGroupId,
    }));

    expect(useTasksStore.getState().activeGroupId).toBeNull();
    expect(useTasksStore.getState().groups).toHaveLength(1);
  });
});

describe('subscribeRealtime', () => {
  it('returns an unsubscribe function', () => {
    const unsubscribe = useTasksStore.getState().subscribeRealtime();
    expect(typeof unsubscribe).toBe('function');
    unsubscribe();
  });
});

describe('fetchTasks', () => {
  it('replaces the task list on page 1', async () => {
    useTasksStore.setState({ tasks: [makeTask({ id: 'stale' })] });
    const fresh = makeTask({ id: 'fresh' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: [fresh], count: 1, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().fetchTasks(1);

    expect(useTasksStore.getState().tasks).toEqual([fresh]);
  });

  it('appends to the task list on page > 1', async () => {
    const page1Task = makeTask({ id: 'p1' });
    useTasksStore.setState({ tasks: [page1Task], page: 1 });
    const page2Task = makeTask({ id: 'p2' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: [page2Task], count: 2, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().fetchTasks(2);

    expect(useTasksStore.getState().tasks).toEqual([page1Task, page2Task]);
  });

  it('drops a stale response whose filters no longer match current state', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const staleResult = { data: [makeTask({ id: 'stale' })], count: 1, error: null };
    const chain = makeSupabaseChain(staleResult);
    chain.then = (resolve: (v: typeof staleResult) => unknown) => {
      gate.then(() => resolve(staleResult));
    };
    vi.mocked(supabase.from).mockReturnValue(chain as ReturnType<typeof supabase.from>);

    const fetchPromise = useTasksStore.getState().fetchTasks(1);
    // Filters change mid-flight (e.g. the user switched groups before the response landed).
    useTasksStore.setState({ activeGroupId: 'g2' });

    release();
    await fetchPromise;

    expect(useTasksStore.getState().tasks).toEqual([]);
  });
});

describe('loadMore', () => {
  it('does nothing when all tasks are already loaded', async () => {
    useTasksStore.setState({
      tasks: [makeTask({ id: 't1' }), makeTask({ id: 't2' })],
      totalCount: 2,
      loading: false,
    });

    await useTasksStore.getState().loadMore();

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('does nothing when a fetch is already in flight', async () => {
    useTasksStore.setState({ tasks: [], totalCount: 5, loading: true });

    await useTasksStore.getState().loadMore();

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('fetches and appends the next page when more data is available', async () => {
    useTasksStore.setState({ tasks: [makeTask({ id: 't1' })], totalCount: 5, page: 1, loading: false });
    const page2Task = makeTask({ id: 't2' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: [page2Task], count: 5, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().loadMore();

    expect(useTasksStore.getState().tasks.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(useTasksStore.getState().page).toBe(2);
  });
});

describe('fetchGroups', () => {
  it('loads groups from supabase', async () => {
    const groups = [makeGroup({ id: 'g1' }), makeGroup({ id: 'g2', is_default: false })];
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: groups, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().fetchGroups();

    expect(useTasksStore.getState().groups).toEqual(groups);
  });
});

describe('createTask', () => {
  it('prepends the created task and returns it on success', async () => {
    useTasksStore.setState({ groups: [makeGroup({ id: 'g1', is_default: true })] });
    const created = makeTask({ id: 'new-task' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: created, error: null }) as ReturnType<typeof supabase.from>);

    const result = await useTasksStore.getState().createTask('New task');

    expect(result).toEqual(created);
    expect(useTasksStore.getState().tasks[0]).toEqual(created);
  });

  it('returns null without calling supabase when no group is resolvable', async () => {
    useTasksStore.setState({ groups: [] });

    const result = await useTasksStore.getState().createTask('New task');

    expect(result).toBeNull();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('surfaces an error toast and returns null when the insert fails', async () => {
    useTasksStore.setState({ groups: [makeGroup({ id: 'g1', is_default: true })] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'fail' } }) as ReturnType<typeof supabase.from>);

    const result = await useTasksStore.getState().createTask('New task');

    expect(result).toBeNull();
    expect(useTasksStore.getState().tasks).toEqual([]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('updateTask', () => {
  it('replaces the task on success', async () => {
    useTasksStore.setState({ tasks: [makeTask({ id: 't1', title: 'Old' })] });
    const updated = makeTask({ id: 't1', title: 'New' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: updated, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().updateTask('t1', { title: 'New' });

    expect(useTasksStore.getState().tasks[0].title).toBe('New');
  });

  it('surfaces an error toast and leaves the task untouched when the update fails', async () => {
    const original = makeTask({ id: 't1', title: 'Old' });
    useTasksStore.setState({ tasks: [original] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'fail' } }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().updateTask('t1', { title: 'New' });

    expect(useTasksStore.getState().tasks[0]).toEqual(original);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('deleteTask', () => {
  it('removes the task and returns true on success', async () => {
    useTasksStore.setState({ tasks: [makeTask({ id: 't1' })] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: null }) as ReturnType<typeof supabase.from>);

    const result = await useTasksStore.getState().deleteTask('t1');

    expect(result).toBe(true);
    expect(useTasksStore.getState().tasks).toEqual([]);
  });

  it('surfaces an error toast, returns false, and keeps the task when the delete fails', async () => {
    const task = makeTask({ id: 't1' });
    useTasksStore.setState({ tasks: [task] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'forbidden' } }) as ReturnType<typeof supabase.from>);

    const result = await useTasksStore.getState().deleteTask('t1');

    expect(result).toBe(false);
    expect(useTasksStore.getState().tasks).toEqual([task]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('createGroup', () => {
  it('appends the created group and returns it on success', async () => {
    const created = makeGroup({ id: 'g-new', name: 'Work' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: created, error: null }) as ReturnType<typeof supabase.from>);

    const result = await useTasksStore.getState().createGroup('Work');

    expect(result).toEqual(created);
    expect(useTasksStore.getState().groups).toContainEqual(created);
  });

  it('surfaces an error toast and returns null when the insert fails', async () => {
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'fail' } }) as ReturnType<typeof supabase.from>);

    const result = await useTasksStore.getState().createGroup('Work');

    expect(result).toBeNull();
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('updateGroup', () => {
  it('replaces the group on success', async () => {
    useTasksStore.setState({ groups: [makeGroup({ id: 'g1', name: 'Old' })] });
    const updated = makeGroup({ id: 'g1', name: 'New' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: updated, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().updateGroup('g1', { name: 'New' });

    expect(useTasksStore.getState().groups[0].name).toBe('New');
  });

  it('surfaces an error toast and leaves the group untouched when the update fails', async () => {
    const original = makeGroup({ id: 'g1', name: 'Old' });
    useTasksStore.setState({ groups: [original] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, error: { message: 'fail' } }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().updateGroup('g1', { name: 'New' });

    expect(useTasksStore.getState().groups[0]).toEqual(original);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});

describe('deleteGroup', () => {
  it('deletes the group directly and clears activeGroupId on success', async () => {
    // Deleting a group deletes its tasks too, via ON DELETE CASCADE on the
    // server — no reassignment, and no RPC.
    const def = makeGroup({ id: 'g1', is_default: true });
    const target = makeGroup({ id: 'g2', is_default: false });
    useTasksStore.setState({ groups: [def, target], activeGroupId: 'g2' });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: [], count: 0, error: null }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().deleteGroup('g2');

    expect(supabase.from).toHaveBeenCalledWith('groups');
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(useTasksStore.getState().groups.map((g) => g.id)).toEqual(['g1']);
    expect(useTasksStore.getState().activeGroupId).toBeNull();
  });

  it('surfaces an error toast and keeps the group when the delete fails', async () => {
    const def = makeGroup({ id: 'g1', is_default: true });
    const target = makeGroup({ id: 'g2', is_default: false });
    useTasksStore.setState({ groups: [def, target] });
    vi.mocked(supabase.from).mockReturnValue(makeSupabaseChain({ data: null, count: 0, error: { message: 'nope' } }) as ReturnType<typeof supabase.from>);

    await useTasksStore.getState().deleteGroup('g2');

    expect(useTasksStore.getState().groups).toHaveLength(2);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('is a no-op for the default group', async () => {
    const def = makeGroup({ id: 'g1', is_default: true });
    useTasksStore.setState({ groups: [def] });

    await useTasksStore.getState().deleteGroup('g1');

    expect(supabase.from).not.toHaveBeenCalled();
    expect(useTasksStore.getState().groups).toHaveLength(1);
  });
});
