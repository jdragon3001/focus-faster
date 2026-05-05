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
  },
}));

import { useTasksStore } from '../../../src/stores/tasks';
import type { Task, Group } from '../../../src/types';

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 't1',
  user_id: 'u1',
  group_id: 'g1',
  title: 'Test task',
  description: null,
  status: 'active',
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
    currentTaskId: null,
    activeGroupId: null,
    statusFilter: 'active',
    searchQuery: '',
    totalCount: 0,
    loading: false,
  });
  vi.clearAllMocks();
});

describe('initial state', () => {
  it('has empty tasks, groups, and null currentTaskId', () => {
    const s = useTasksStore.getState();
    expect(s.tasks).toEqual([]);
    expect(s.groups).toEqual([]);
    expect(s.currentTaskId).toBeNull();
    expect(s.statusFilter).toBe('active');
  });
});

describe('setCurrentTask', () => {
  it('updates currentTaskId', () => {
    useTasksStore.getState().setCurrentTask('task-123');
    expect(useTasksStore.getState().currentTaskId).toBe('task-123');
  });

  it('accepts null to deselect', () => {
    useTasksStore.setState({ currentTaskId: 'task-123' });
    useTasksStore.getState().setCurrentTask(null);
    expect(useTasksStore.getState().currentTaskId).toBeNull();
  });
});

describe('setStatusFilter', () => {
  it('updates statusFilter', () => {
    useTasksStore.getState().setStatusFilter('completed');
    expect(useTasksStore.getState().statusFilter).toBe('completed');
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

  it('deleting current task clears currentTaskId', () => {
    useTasksStore.setState({ tasks: [makeTask({ id: 't1' })], currentTaskId: 't1' });

    useTasksStore.setState((s) => ({
      tasks: s.tasks.filter((t) => t.id !== 't1'),
      currentTaskId: s.currentTaskId === 't1' ? null : s.currentTaskId,
    }));

    expect(useTasksStore.getState().currentTaskId).toBeNull();
  });

  it('deleting a different task preserves currentTaskId', () => {
    useTasksStore.setState({
      tasks: [makeTask({ id: 't1' }), makeTask({ id: 't2' })],
      currentTaskId: 't2',
    });

    useTasksStore.setState((s) => ({
      tasks: s.tasks.filter((t) => t.id !== 't1'),
      currentTaskId: s.currentTaskId === 't1' ? null : s.currentTaskId,
    }));

    expect(useTasksStore.getState().currentTaskId).toBe('t2');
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
