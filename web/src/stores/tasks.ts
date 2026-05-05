import { create } from 'zustand';
import { api } from '../lib/api';
import type { Task, Group, PaginatedMeta } from '../types';

interface TasksState {
  tasks: Task[];
  groups: Group[];
  currentTaskId: string | null;
  activeGroupId: string | null;
  statusFilter: 'active' | 'completed';
  searchQuery: string;
  meta: PaginatedMeta | null;
  loading: boolean;

  setCurrentTask: (id: string | null) => void;
  setActiveGroup: (id: string | null) => void;
  setStatusFilter: (status: 'active' | 'completed') => void;
  setSearchQuery: (query: string) => void;

  fetchTasks: (page?: number) => Promise<void>;
  fetchGroups: () => Promise<void>;
  createTask: (title: string, groupId?: string) => Promise<Task | null>;
  updateTask: (id: string, updates: Partial<Pick<Task, 'title' | 'status' | 'ended_at' | 'group_id'>>) => Promise<void>;
  deleteTask: (id: string) => Promise<boolean>;
  createGroup: (name: string, color?: string) => Promise<Group | null>;
  updateGroup: (id: string, updates: Partial<Pick<Group, 'name' | 'color' | 'order'>>) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;

  // SSE handlers
  handleTaskCreated: (task: Task) => void;
  handleTaskUpdated: (task: Task) => void;
  handleTaskDeleted: (taskId: string) => void;
  handleGroupCreated: (group: Group) => void;
  handleGroupUpdated: (group: Group) => void;
  handleGroupDeleted: (groupId: string) => void;
}

export const useTasksStore = create<TasksState>((set, get) => ({
  tasks: [],
  groups: [],
  currentTaskId: null,
  activeGroupId: null,
  statusFilter: 'active',
  searchQuery: '',
  meta: null,
  loading: false,

  setCurrentTask: (id) => set({ currentTaskId: id }),
  setActiveGroup: (id) => {
    set({ activeGroupId: id });
    get().fetchTasks();
  },
  setStatusFilter: (status) => {
    set({ statusFilter: status });
    get().fetchTasks();
  },
  setSearchQuery: (query) => set({ searchQuery: query }),

  fetchTasks: async (page = 1) => {
    set({ loading: true });
    const { activeGroupId, statusFilter, searchQuery } = get();
    const params = new URLSearchParams({ page: String(page), limit: '50', status: statusFilter });
    if (activeGroupId) params.set('group_id', activeGroupId);
    if (searchQuery) params.set('q', searchQuery);

    const res = await api.get<Task[]>(`/tasks?${params}`);
    if (res.success && res.data) {
      set({ tasks: res.data, meta: res.meta ?? null, loading: false });
    } else {
      set({ loading: false });
    }
  },

  fetchGroups: async () => {
    const res = await api.get<Group[]>('/groups');
    if (res.success && res.data) {
      set({ groups: res.data });
    }
  },

  createTask: async (title, groupId) => {
    const res = await api.post<Task>('/tasks', { title, group_id: groupId });
    if (res.success && res.data) {
      set((s) => ({ tasks: [res.data!, ...s.tasks] }));
      return res.data;
    }
    return null;
  },

  updateTask: async (id, updates) => {
    const res = await api.patch<Task>(`/tasks/${id}`, updates);
    if (res.success && res.data) {
      set((s) => ({ tasks: s.tasks.map((t) => t.id === id ? res.data! : t) }));
    }
  },

  deleteTask: async (id) => {
    const res = await api.delete(`/tasks/${id}`);
    if (!res.success) return false;
    set((s) => ({
      tasks: s.tasks.filter((t) => t.id !== id),
      currentTaskId: s.currentTaskId === id ? null : s.currentTaskId,
    }));
    return true;
  },

  createGroup: async (name, color) => {
    const res = await api.post<Group>('/groups', { name, color });
    if (res.success && res.data) {
      set((s) => ({ groups: [...s.groups, res.data!] }));
      return res.data;
    }
    return null;
  },

  updateGroup: async (id, updates) => {
    const res = await api.patch<Group>(`/groups/${id}`, updates);
    if (res.success && res.data) {
      set((s) => ({ groups: s.groups.map((g) => g.id === id ? res.data! : g) }));
    }
  },

  deleteGroup: async (id) => {
    const res = await api.delete(`/groups/${id}`);
    if (res.success) {
      set((s) => ({
        groups: s.groups.filter((g) => g.id !== id),
        activeGroupId: s.activeGroupId === id ? null : s.activeGroupId,
      }));
      get().fetchTasks();
    }
  },

  handleTaskCreated: (task) => set((s) => {
    const matchesGroup = !s.activeGroupId || task.group_id === s.activeGroupId;
    const matchesStatus = task.status === s.statusFilter;
    if (!matchesGroup || !matchesStatus) return s;
    return { tasks: [task, ...s.tasks] };
  }),
  handleTaskUpdated: (task) => set((s) => {
    const matchesGroup = !s.activeGroupId || task.group_id === s.activeGroupId;
    const matchesStatus = task.status === s.statusFilter;
    const existed = s.tasks.some((t) => t.id === task.id);
    if (existed) {
      if (!matchesGroup || !matchesStatus) {
        return { tasks: s.tasks.filter((t) => t.id !== task.id) };
      }
      return { tasks: s.tasks.map((t) => t.id === task.id ? task : t) };
    }
    if (matchesGroup && matchesStatus) {
      return { tasks: [task, ...s.tasks] };
    }
    return s;
  }),
  handleTaskDeleted: (taskId) => set((s) => ({
    tasks: s.tasks.filter((t) => t.id !== taskId),
    currentTaskId: s.currentTaskId === taskId ? null : s.currentTaskId,
  })),
  handleGroupCreated: (group) => {
    set((s) => ({ groups: [...s.groups, group] }));
    get().fetchTasks();
  },
  handleGroupUpdated: (group) => set((s) => ({ groups: s.groups.map((g) => g.id === group.id ? group : g) })),
  handleGroupDeleted: (groupId) => set((s) => ({
    groups: s.groups.filter((g) => g.id !== groupId),
    activeGroupId: s.activeGroupId === groupId ? null : s.activeGroupId,
  })),
}));
