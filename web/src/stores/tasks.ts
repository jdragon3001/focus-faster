import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { reportError } from './report-error';
import type { Task, Group } from '../types';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

interface TasksState {
  tasks: Task[];
  groups: Group[];
  activeGroupId: string | null;
  completionFilter: 'incomplete' | 'completed';
  searchQuery: string;
  totalCount: number;
  page: number;
  loading: boolean;

  setActiveGroup: (id: string | null) => void;
  setCompletionFilter: (filter: 'incomplete' | 'completed') => void;
  setSearchQuery: (query: string) => void;

  fetchTasks: (page?: number) => Promise<void>;
  loadMore: () => Promise<void>;
  fetchGroups: () => Promise<void>;
  createTask: (title: string, groupId?: string) => Promise<Task | null>;
  updateTask: (id: string, updates: Partial<Pick<Task, 'title' | 'ended_at' | 'group_id'>>) => Promise<void>;
  deleteTask: (id: string) => Promise<boolean>;
  createGroup: (name: string, color?: string) => Promise<Group | null>;
  updateGroup: (id: string, updates: Partial<Pick<Group, 'name' | 'color' | 'sort_order'>>) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;

  subscribeRealtime: () => () => void;
}

const PAGE_SIZE = 50;

export const useTasksStore = create<TasksState>((set, get) => ({
  tasks: [],
  groups: [],
  activeGroupId: null,
  completionFilter: 'incomplete',
  searchQuery: '',
  totalCount: 0,
  page: 1,
  loading: false,

  setActiveGroup: (id) => {
    set({ activeGroupId: id });
    get().fetchTasks();
  },
  setCompletionFilter: (filter) => {
    set({ completionFilter: filter });
    get().fetchTasks();
  },
  setSearchQuery: (query) => set({ searchQuery: query }),

  fetchTasks: async (page = 1) => {
    set({ loading: true });
    const { activeGroupId, completionFilter, searchQuery } = get();
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('tasks')
      .select('*', { count: 'exact' });

    if (completionFilter === 'incomplete') {
      query = query.is('ended_at', null);
    } else {
      query = query.not('ended_at', 'is', null);
    }

    query = query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (activeGroupId) {
      query = query.eq('group_id', activeGroupId);
    }

    if (searchQuery) {
      query = query.or(`title.ilike.%${searchQuery}%,description.ilike.%${searchQuery}%`);
    }

    const { data, count, error } = await query;

    // Rapid group/filter/search switching can land responses out of order; drop
    // any whose filters no longer match current state.
    const current = get();
    if (
      current.activeGroupId !== activeGroupId ||
      current.completionFilter !== completionFilter ||
      current.searchQuery !== searchQuery
    ) {
      // Still clear the spinner: if this stale response is the last one in
      // flight, leaving it set would hang the list on "Loading..." forever.
      set({ loading: false });
      return;
    }

    if (reportError(error, 'load your tasks')) {
      set({ loading: false });
      return;
    }

    if (data) {
      set({
        tasks: page === 1 ? data : [...current.tasks, ...data],
        totalCount: count ?? 0,
        page,
        loading: false,
      });
    } else {
      set({ loading: false });
    }
  },

  loadMore: async () => {
    const { page, tasks, totalCount, loading } = get();
    if (loading || tasks.length >= totalCount) return;
    await get().fetchTasks(page + 1);
  },

  fetchGroups: async () => {
    const { data, error } = await supabase
      .from('groups')
      .select('*')
      .order('sort_order', { ascending: true });

    if (reportError(error, 'load your groups')) return;
    if (data) {
      set({ groups: data });
    }
  },

  createTask: async (title, groupId) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    let resolvedGroupId = groupId;
    if (!resolvedGroupId) {
      const defaultGroup = get().groups.find((g) => g.is_default);
      resolvedGroupId = defaultGroup?.id;
    }
    if (!resolvedGroupId) return null;

    const { data, error } = await supabase
      .from('tasks')
      .insert({ user_id: user.id, title, group_id: resolvedGroupId })
      .select()
      .single();

    if (reportError(error, 'create the task')) return null;
    if (data) {
      set((s) => ({ tasks: [data, ...s.tasks] }));
      return data;
    }
    return null;
  },

  updateTask: async (id, updates) => {
    const { error, data } = await supabase
      .from('tasks')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (reportError(error, 'update the task')) return;
    if (data) {
      set((s) => ({ tasks: s.tasks.map((t) => t.id === id ? data : t) }));
    }
  },

  deleteTask: async (id) => {
    const { error } = await supabase.from('tasks').delete().eq('id', id);
    if (reportError(error, 'delete the task')) return false;
    set((s) => ({
      tasks: s.tasks.filter((t) => t.id !== id),
    }));
    return true;
  },

  createGroup: async (name, color) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const groups = get().groups;
    const maxOrder = groups.length > 0 ? Math.max(...groups.map((g) => g.sort_order)) : 0;

    const { data, error } = await supabase
      .from('groups')
      .insert({ user_id: user.id, name, color: color ?? null, sort_order: maxOrder + 1 })
      .select()
      .single();

    if (reportError(error, 'create the group')) return null;
    if (data) {
      set((s) => ({ groups: [...s.groups, data] }));
      return data;
    }
    return null;
  },

  updateGroup: async (id, updates) => {
    const { data, error } = await supabase
      .from('groups')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (reportError(error, 'update the group')) return;
    if (data) {
      set((s) => ({ groups: s.groups.map((g) => g.id === id ? data : g) }));
    }
  },

  deleteGroup: async (id) => {
    const group = get().groups.find((g) => g.id === id);
    if (!group || group.is_default) return;

    // Deleting a group deletes everything in it: the FK on tasks.group_id is
    // ON DELETE CASCADE, which carries on through sub-steps and log entries.
    // Callers must confirm first — this destroys voice recordings and cannot be
    // undone.
    const { error } = await supabase.from('groups').delete().eq('id', id);
    if (reportError(error, 'delete the group')) return;

    set((s) => ({
      groups: s.groups.filter((g) => g.id !== id),
      activeGroupId: s.activeGroupId === id ? null : s.activeGroupId,
    }));
    get().fetchTasks();
  },

  subscribeRealtime: () => {
    const channel = supabase
      .channel('tasks-and-groups')
      .on<Task>(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks' },
        (payload: RealtimePostgresChangesPayload<Task>) => {
          const { completionFilter, activeGroupId } = get();

          if (payload.eventType === 'INSERT') {
            const task = payload.new;
            const matchesGroup = !activeGroupId || task.group_id === activeGroupId;
            const isCompleted = task.ended_at !== null;
            const matchesFilter = completionFilter === 'completed' ? isCompleted : !isCompleted;
            if (matchesGroup && matchesFilter) {
              set((s) => {
                if (s.tasks.some((t) => t.id === task.id)) return s;
                return { tasks: [task, ...s.tasks] };
              });
            }
          } else if (payload.eventType === 'UPDATE') {
            const task = payload.new;
            const matchesGroup = !activeGroupId || task.group_id === activeGroupId;
            const isCompleted = task.ended_at !== null;
            const matchesFilter = completionFilter === 'completed' ? isCompleted : !isCompleted;
            set((s) => {
              const existed = s.tasks.some((t) => t.id === task.id);
              if (existed) {
                if (!matchesGroup || !matchesFilter) {
                  return { tasks: s.tasks.filter((t) => t.id !== task.id) };
                }
                return { tasks: s.tasks.map((t) => t.id === task.id ? task : t) };
              }
              if (matchesGroup && matchesFilter) {
                return { tasks: [task, ...s.tasks] };
              }
              return s;
            });
          } else if (payload.eventType === 'DELETE' && payload.old?.id) {
            const taskId = payload.old.id;
            set((s) => ({
              tasks: s.tasks.filter((t) => t.id !== taskId),
            }));
          }
        }
      )
      .on<Group>(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'groups' },
        (payload: RealtimePostgresChangesPayload<Group>) => {
          if (payload.eventType === 'INSERT') {
            set((s) => {
              if (s.groups.some((g) => g.id === payload.new.id)) return s;
              return { groups: [...s.groups, payload.new] };
            });
          } else if (payload.eventType === 'UPDATE') {
            set((s) => ({ groups: s.groups.map((g) => g.id === payload.new.id ? payload.new : g) }));
          } else if (payload.eventType === 'DELETE' && payload.old?.id) {
            set((s) => ({
              groups: s.groups.filter((g) => g.id !== payload.old!.id),
              activeGroupId: s.activeGroupId === payload.old!.id ? null : s.activeGroupId,
            }));
            get().fetchTasks();
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  },
}));
