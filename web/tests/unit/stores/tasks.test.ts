import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useTasksStore } from '../../../src/stores/tasks';
import type { Task, Group } from '../../../src/types';

vi.mock('../../../src/lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/lib/api')>();
  return {
    ...real,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
      upload: vi.fn(),
    },
  };
});

import { api } from '../../../src/lib/api';
const mockApi = api as Record<string, ReturnType<typeof vi.fn>>;

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 't1',
  user_id: 'u1',
  group_id: 'g1',
  title: 'Test task',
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
  order: 1000,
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
    meta: null,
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
  it('updates statusFilter and triggers fetchTasks', async () => {
    mockApi.get.mockResolvedValue({ success: true, data: [] });

    useTasksStore.getState().setStatusFilter('completed');

    expect(useTasksStore.getState().statusFilter).toBe('completed');
    // fetchTasks is called asynchronously; wait a tick
    await new Promise((r) => setTimeout(r, 0));
    expect(mockApi.get).toHaveBeenCalled();
  });
});

describe('fetchTasks', () => {
  it('calls GET /tasks with correct status param', async () => {
    mockApi.get.mockResolvedValueOnce({ success: true, data: [] });

    await useTasksStore.getState().fetchTasks();

    expect(mockApi.get).toHaveBeenCalledWith(expect.stringContaining('status=active'));
  });

  it('includes group_id param when activeGroupId is set', async () => {
    useTasksStore.setState({ activeGroupId: 'g42' });
    mockApi.get.mockResolvedValueOnce({ success: true, data: [] });

    await useTasksStore.getState().fetchTasks();

    expect(mockApi.get).toHaveBeenCalledWith(expect.stringContaining('group_id=g42'));
  });

  it('includes page param', async () => {
    mockApi.get.mockResolvedValueOnce({ success: true, data: [] });

    await useTasksStore.getState().fetchTasks(3);

    expect(mockApi.get).toHaveBeenCalledWith(expect.stringContaining('page=3'));
  });

  it('sets tasks from successful response', async () => {
    const tasks = [makeTask({ id: 't1' }), makeTask({ id: 't2' })];
    mockApi.get.mockResolvedValueOnce({ success: true, data: tasks });

    await useTasksStore.getState().fetchTasks();

    expect(useTasksStore.getState().tasks).toEqual(tasks);
    expect(useTasksStore.getState().loading).toBe(false);
  });

  it('sets loading false even on API failure', async () => {
    mockApi.get.mockResolvedValueOnce({ success: false, error: 'Server error' });

    await useTasksStore.getState().fetchTasks();

    expect(useTasksStore.getState().loading).toBe(false);
    expect(useTasksStore.getState().tasks).toEqual([]);
  });
});

describe('createTask', () => {
  it('calls POST /tasks and returns the created task', async () => {
    const task = makeTask({ title: 'My new task' });
    mockApi.post.mockResolvedValueOnce({ success: true, data: task });

    const result = await useTasksStore.getState().createTask('My new task', 'g1');

    expect(mockApi.post).toHaveBeenCalledWith('/tasks', { title: 'My new task', group_id: 'g1' });
    expect(result).toEqual(task);
  });

  it('returns null on failure', async () => {
    mockApi.post.mockResolvedValueOnce({ success: false });

    const result = await useTasksStore.getState().createTask('Bad task');
    expect(result).toBeNull();
  });
});

describe('SSE handlers', () => {
  it('handleTaskCreated prepends task to list', () => {
    const existing = makeTask({ id: 'old' });
    useTasksStore.setState({ tasks: [existing] });

    const newTask = makeTask({ id: 'new' });
    useTasksStore.getState().handleTaskCreated(newTask);

    expect(useTasksStore.getState().tasks[0]).toEqual(newTask);
    expect(useTasksStore.getState().tasks[1]).toEqual(existing);
  });

  it('handleTaskUpdated replaces the matching task in-place', () => {
    const t1 = makeTask({ id: 't1', title: 'Old title' });
    const t2 = makeTask({ id: 't2' });
    useTasksStore.setState({ tasks: [t1, t2] });

    const updated = makeTask({ id: 't1', title: 'New title' });
    useTasksStore.getState().handleTaskUpdated(updated);

    const tasks = useTasksStore.getState().tasks;
    expect(tasks.find((t) => t.id === 't1')?.title).toBe('New title');
    expect(tasks).toHaveLength(2);
  });

  it('handleTaskDeleted removes the task from the list', () => {
    const t1 = makeTask({ id: 't1' });
    const t2 = makeTask({ id: 't2' });
    useTasksStore.setState({ tasks: [t1, t2] });

    useTasksStore.getState().handleTaskDeleted('t1');

    const tasks = useTasksStore.getState().tasks;
    expect(tasks.map((t) => t.id)).toEqual(['t2']);
  });

  it('handleTaskDeleted clears currentTaskId when deleted task was selected', () => {
    useTasksStore.setState({ tasks: [makeTask({ id: 't1' })], currentTaskId: 't1' });

    useTasksStore.getState().handleTaskDeleted('t1');

    expect(useTasksStore.getState().currentTaskId).toBeNull();
  });

  it('handleTaskDeleted leaves currentTaskId intact when a different task is deleted', () => {
    useTasksStore.setState({
      tasks: [makeTask({ id: 't1' }), makeTask({ id: 't2' })],
      currentTaskId: 't2',
    });

    useTasksStore.getState().handleTaskDeleted('t1');

    expect(useTasksStore.getState().currentTaskId).toBe('t2');
  });
});
