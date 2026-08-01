import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTasksStore } from '../stores/tasks';
import { useToastStore } from '../stores/toast';
import { useVoiceCommand } from '../hooks/useVoiceCommand';
import { ConfirmDialog } from './ConfirmDialog';
import type { Task } from '../types';

function formatDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();

  if (isToday) return 'Today';
  if (isYesterday) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function groupTasksByDate(tasks: Task[]): Map<string, Task[]> {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = formatDate(task.created_at);
    const group = groups.get(key) ?? [];
    group.push(task);
    groups.set(key, group);
  }
  return groups;
}

interface ContextMenuState {
  taskId: string;
  x: number;
  y: number;
}

interface TaskListProps {
  selectedTaskId: string | null;
  onSelectTask: (id: string | null) => void;
}

type PendingDelete =
  | { kind: 'task'; id: string; title: string }
  | { kind: 'bulk'; ids: string[] }
  | { kind: 'group'; id: string; name: string };

export function TaskList({ selectedTaskId, onSelectTask }: TaskListProps) {
  // Per-field selectors: subscribing to the whole store re-rendered this tree
  // (and TaskDetail/LogTimeline/SubstepList) on every keystroke in the search box.
  const tasks = useTasksStore((s) => s.tasks);
  const completionFilter = useTasksStore((s) => s.completionFilter);
  const searchQuery = useTasksStore((s) => s.searchQuery);
  const groups = useTasksStore((s) => s.groups);
  const activeGroupId = useTasksStore((s) => s.activeGroupId);
  const loading = useTasksStore((s) => s.loading);
  const totalCount = useTasksStore((s) => s.totalCount);
  const setCompletionFilter = useTasksStore((s) => s.setCompletionFilter);
  const setActiveGroup = useTasksStore((s) => s.setActiveGroup);
  const setSearchQuery = useTasksStore((s) => s.setSearchQuery);
  const fetchTasks = useTasksStore((s) => s.fetchTasks);
  const loadMore = useTasksStore((s) => s.loadMore);
  const fetchGroups = useTasksStore((s) => s.fetchGroups);
  const createTask = useTasksStore((s) => s.createTask);
  const updateGroup = useTasksStore((s) => s.updateGroup);
  const deleteGroup = useTasksStore((s) => s.deleteGroup);
  const updateTask = useTasksStore((s) => s.updateTask);
  const deleteTask = useTasksStore((s) => s.deleteTask);
  const addToast = useToastStore((s) => s.addToast);

  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createMode, setCreateMode] = useState<'voice' | 'type'>('voice');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [dragGroupId, setDragGroupId] = useState<string | null>(null);
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const newTaskInputRef = useRef<HTMLInputElement>(null);
  const groupDropdownRef = useRef<HTMLDivElement>(null);

  // Voice new-task via global voice command
  const { isRecording: rawIsRecording, duration, phase: rawVoicePhase, error: micError, activeSource, toggle: toggleVoice, cancel: cancelVoice } = useVoiceCommand();
  const isOwnSource = activeSource === 'create_task';
  const voicePhase = isOwnSource || activeSource === null ? rawVoicePhase : 'idle';
  const isRecording = isOwnSource && rawIsRecording;

  useEffect(() => {
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => {
      fetchTasks();
    }, 300);
    return () => { if (searchTimeout.current) clearTimeout(searchTimeout.current); };
  }, [searchQuery, fetchTasks]);

  // Close context menu on click outside or escape
  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => setContextMenu(null);
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setContextMenu(null); };
    window.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [contextMenu]);

  // Close group dropdown on click outside
  useEffect(() => {
    if (!groupDropdownOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (groupDropdownRef.current && !groupDropdownRef.current.contains(e.target as Node)) {
        setGroupDropdownOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setGroupDropdownOpen(false); };
    window.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [groupDropdownOpen]);

  // Clear selection when switching tabs
  useEffect(() => {
    setSelectedIds(new Set());
  }, [completionFilter]);

  const handleCreateTask = async () => {
    const title = newTaskTitle.trim();
    if (!title) return;
    setIsCreating(true);
    const task = await createTask(title, activeGroupId ?? undefined);
    setIsCreating(false);
    if (task) {
      setNewTaskTitle('');
      onSelectTask(task.id);
      addToast(`Created "${task.title}"`, 'success');
    } else {
      addToast('Failed to create task — check server connection', 'error');
    }
  };

  const handleVoiceNewTask = async () => {
    await toggleVoice(isRecording ? undefined : 'create_task');
  };

  const handleContextMenu = (e: React.MouseEvent, taskId: string) => {
    e.preventDefault();
    setContextMenu({ taskId, x: e.clientX, y: e.clientY });
  };

  const handleMarkDone = async (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (!task.ended_at) {
      await updateTask(taskId, { ended_at: new Date().toISOString() });
    } else {
      await updateTask(taskId, { ended_at: null });
    }
    setContextMenu(null);
  };

  const handleDeleteTask = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    setContextMenu(null);
    setPendingDelete({ kind: 'task', id: taskId, title: task?.title ?? 'this task' });
  };

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      if (pendingDelete.kind === 'task') {
        await deleteTask(pendingDelete.id);
      } else if (pendingDelete.kind === 'bulk') {
        const { ids } = pendingDelete;
        await Promise.all(ids.map((id) => deleteTask(id)));
        setSelectedIds(new Set());
        addToast(`Deleted ${ids.length} task${ids.length > 1 ? 's' : ''}`, 'success');
      } else {
        await deleteGroup(pendingDelete.id);
        if (activeGroupId === pendingDelete.id) setActiveGroup(null);
      }
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  }, [pendingDelete, deleteTask, deleteGroup, addToast, activeGroupId, setActiveGroup]);

  const toggleSelect = (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedIds.size === tasks.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(tasks.map((t) => t.id)));
    }
  };

  const handleBulkMarkDone = useCallback(async () => {
    const ids = Array.from(selectedIds);
    await Promise.all(ids.map((id) => updateTask(id, { ended_at: new Date().toISOString() })));
    setSelectedIds(new Set());
    addToast(`Marked ${ids.length} task${ids.length > 1 ? 's' : ''} as done`, 'success');
  }, [selectedIds, updateTask, addToast]);

  const handleBulkDelete = useCallback(() => {
    setPendingDelete({ kind: 'bulk', ids: Array.from(selectedIds) });
  }, [selectedIds]);

  const grouped = useMemo(() => groupTasksByDate(tasks), [tasks]);
  const contextTask = contextMenu ? tasks.find((t) => t.id === contextMenu.taskId) : null;
  const activeGroup = groups.find((g) => g.id === activeGroupId);

  return (
    <div className="w-full flex flex-col bg-slate-50 dark:bg-slate-950 border-r border-slate-200 dark:border-white/5 h-full select-none">
      {/* Header */}
      <div className="px-4 pt-4 pb-2">
        {/* Group dropdown + Active/Done toggle */}
        <div className="flex items-center justify-between mb-3">
          {/* Group dropdown */}
          <div className="relative" ref={groupDropdownRef}>
            <button
              onClick={() => setGroupDropdownOpen(!groupDropdownOpen)}
              className="flex items-center gap-1 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <span className="truncate max-w-[100px]">{activeGroup && !activeGroup.is_default ? activeGroup.name : 'All Tasks'}</span>
              <svg className="w-3 h-3 text-slate-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {groupDropdownOpen && (
              <div className="absolute top-full left-0 mt-1 z-50 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl py-1 min-w-[160px]">
                <button
                  onClick={() => { setActiveGroup(null); setGroupDropdownOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 text-sm transition-colors ${
                    !activeGroupId
                      ? 'text-accent-blue bg-accent-blue/10'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  All Tasks
                </button>
                {groups.filter((g) => !g.is_default).map((g) => (
                  <div
                    key={g.id}
                    draggable={editingGroupId !== g.id}
                    onDragStart={(e) => { e.stopPropagation(); setDragGroupId(g.id); }}
                    onDragEnd={() => setDragGroupId(null)}
                    onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      if (!dragGroupId || dragGroupId === g.id) return;
                      const nonDefault = groups.filter((gr) => !gr.is_default);
                      const fromIdx = nonDefault.findIndex((gr) => gr.id === dragGroupId);
                      const toIdx = nonDefault.findIndex((gr) => gr.id === g.id);
                      if (fromIdx < 0 || toIdx < 0) return;
                      const reordered = [...nonDefault];
                      const [moved] = reordered.splice(fromIdx, 1);
                      reordered.splice(toIdx, 0, moved);
                      for (let i = 0; i < reordered.length; i++) {
                        if (reordered[i].sort_order !== i + 1) {
                          await updateGroup(reordered[i].id, { sort_order: i + 1 });
                        }
                      }
                      await fetchGroups();
                      setDragGroupId(null);
                    }}
                    className={`flex items-center group/gitem px-2 py-1.5 transition-colors ${
                      dragGroupId === g.id ? 'opacity-40' : ''
                    } ${
                      activeGroupId === g.id
                        ? 'bg-accent-blue/10'
                        : dragGroupId ? 'hover:bg-slate-200 dark:hover:bg-white/15' : 'hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex-shrink-0 cursor-grab active:cursor-grabbing text-slate-400 dark:text-slate-600 mr-1.5" title="Drag to reorder">
                      <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor">
                        <circle cx="5" cy="3" r="1.2" /><circle cx="11" cy="3" r="1.2" />
                        <circle cx="5" cy="8" r="1.2" /><circle cx="11" cy="8" r="1.2" />
                        <circle cx="5" cy="13" r="1.2" /><circle cx="11" cy="13" r="1.2" />
                      </svg>
                    </span>
                    {editingGroupId === g.id ? (
                      <input
                        value={editGroupName}
                        onChange={(e) => setEditGroupName(e.target.value)}
                        onBlur={async () => {
                          const name = editGroupName.trim();
                          if (name && name !== g.name) await updateGroup(g.id, { name });
                          setEditingGroupId(null);
                        }}
                        onKeyDown={async (e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            const name = editGroupName.trim();
                            if (name && name !== g.name) await updateGroup(g.id, { name });
                            setEditingGroupId(null);
                          }
                          if (e.key === 'Escape') setEditingGroupId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        autoFocus
                        className="flex-1 bg-slate-100 dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 rounded px-2 py-0.5 text-sm outline-none min-w-0"
                      />
                    ) : (
                      <button
                        onClick={() => { setActiveGroup(g.id); setGroupDropdownOpen(false); setEditingGroupId(null); }}
                        className={`flex-1 text-left text-sm truncate ${
                          activeGroupId === g.id
                            ? 'text-accent-blue'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {g.name}
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditingGroupId(g.id); setEditGroupName(g.name); }}
                      className="opacity-0 group-hover/gitem:opacity-100 text-slate-400 hover:text-accent-blue text-xs transition-opacity ml-1 flex-shrink-0"
                      title="Rename"
                    >
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                      </svg>
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPendingDelete({ kind: 'group', id: g.id, name: g.name });
                      }}
                      className="opacity-0 group-hover/gitem:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity ml-1 flex-shrink-0"
                      title="Delete group"
                    >
                      {'\u2715'}
                    </button>
                  </div>
                ))}
                <div className="border-t border-slate-200 dark:border-white/5 my-1" />
                <Link
                  to="/app/settings"
                  onClick={() => setGroupDropdownOpen(false)}
                  className="block w-full text-left px-3 py-1.5 text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                >
                  Manage groups...
                </Link>
              </div>
            )}
          </div>

          {/* Active/Done toggle */}
          <div className="flex bg-slate-100 dark:bg-slate-800/50 rounded p-0.5 gap-0.5">
            {(['incomplete', 'completed'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setCompletionFilter(s)}
                className={`px-3 py-1 md:px-1.5 md:py-0.5 rounded text-xs md:text-[9px] font-medium transition-colors ${
                  completionFilter === s
                    ? 'bg-white dark:bg-white/10 text-slate-700 dark:text-slate-300 shadow-sm'
                    : 'text-slate-400 dark:text-slate-600 dark:hover:text-slate-500 hover:text-slate-600'
                }`}
              >
                {s === 'incomplete' ? 'Active' : 'Done'}
              </button>
            ))}
          </div>
        </div>

        {/* Search */}
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search tasks..."
          className="w-full bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-2.5 py-2 md:py-1 text-sm md:text-xs outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
        />
      </div>

      {/* Create task bar */}
      <div className="px-4 pb-2">
        {createMode === 'voice' ? (
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleVoiceNewTask}
              disabled={voicePhase === 'transcribing'}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 md:py-1.5 rounded-md text-xs font-medium transition-colors ${
                isRecording
                  ? 'bg-accent-rose/15 text-accent-rose hover:bg-accent-rose/25'
                  : voicePhase === 'transcribing'
                    ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 cursor-wait'
                    : 'bg-accent-blue/10 text-accent-blue hover:bg-accent-blue/20'
              }`}
            >
              {isRecording ? (
                <>
                  <span className="w-2 h-2 rounded-sm bg-accent-rose animate-pulse" />
                  <span>{formatRecordingDuration(duration)} — tap to stop</span>
                  <span
                    role="button"
                    onClick={(e) => { e.stopPropagation(); cancelVoice(); }}
                    className="ml-0.5 text-accent-rose/50 hover:text-accent-rose text-[10px] cursor-pointer"
                  >
                    cancel
                  </span>
                </>
              ) : voicePhase === 'transcribing' ? (
                <>
                  <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Creating task...
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
                  </svg>
                  Create task
                </>
              )}
            </button>
            <button
              onClick={() => { setCreateMode('type'); setTimeout(() => newTaskInputRef.current?.focus(), 0); }}
              className="px-2 py-1.5 text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
              title="Switch to type mode"
            >
              Type
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setCreateMode('voice')}
              className="flex-shrink-0 p-1.5 text-slate-400 hover:text-accent-blue transition-colors"
              title="Switch to voice mode"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
              </svg>
            </button>
            <input
              ref={newTaskInputRef}
              type="text"
              placeholder="New task..."
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !isCreating) handleCreateTask(); }}
              disabled={isCreating}
              className="flex-1 min-w-0 bg-slate-100 border border-slate-200 text-slate-700 placeholder:text-slate-400 dark:bg-slate-800/50 dark:border-white/5 dark:text-slate-300 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1 text-xs outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors disabled:opacity-50"
            />
            {newTaskTitle.trim() && (
              <button
                onClick={handleCreateTask}
                disabled={isCreating}
                className="flex-shrink-0 p-1.5 text-accent-blue hover:text-accent-blue/80 transition-colors disabled:opacity-50"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </button>
            )}
          </div>
        )}
        {micError && <div className="text-accent-rose text-[10px] mt-1">{micError}</div>}
      </div>

      {/* Bulk actions bar */}
      {selectedIds.size > 0 && (
        <div className="px-4 pb-2 flex items-center gap-1.5">
          <button
            onClick={handleSelectAll}
            className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
          >
            {selectedIds.size === tasks.length ? 'Deselect all' : 'Select all'}
          </button>
          <div className="flex-1" />
          {completionFilter === 'incomplete' && (
            <button
              onClick={handleBulkMarkDone}
              className="text-[10px] text-accent-green/70 hover:text-accent-green transition-colors"
            >
              Mark Done ({selectedIds.size})
            </button>
          )}
          <button
            onClick={handleBulkDelete}
            className="text-[10px] text-red-500/70 hover:text-red-400 transition-colors"
          >
            Delete ({selectedIds.size})
          </button>
        </div>
      )}

      {/* Task list */}
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {loading && tasks.length === 0 && (
          <div className="text-center text-text-muted text-xs py-8">Loading...</div>
        )}
        {!loading && tasks.length === 0 && (
          <div className="px-2 py-4 text-xs text-slate-600 text-center">
            {completionFilter === 'incomplete' ? 'No tasks yet' : 'No completed tasks'}
            {completionFilter === 'incomplete' && searchQuery === '' && (
              <div className="mt-2 text-[10px] text-slate-500">
                Type above or voice-create to get started
              </div>
            )}
          </div>
        )}
        {Array.from(grouped.entries()).map(([date, dateTasks]) => (
          <div key={date}>
            <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-600 font-medium">{date}</div>
            <div className="space-y-0.5">
              {dateTasks.map((task) => (
                <div
                  key={task.id}
                  onContextMenu={(e) => handleContextMenu(e, task.id)}
                  className={`group/task w-full text-left px-3 md:px-2.5 py-2.5 md:py-1.5 rounded-md text-base md:text-sm flex items-center gap-2 transition-colors cursor-pointer ${
                    selectedTaskId === task.id
                      ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-slate-100'
                      : task.ended_at
                        ? 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                  onClick={() => onSelectTask(task.id)}
                >
                  {/* Checkbox / status indicator */}
                  <button
                    onClick={(e) => toggleSelect(task.id, e)}
                    className={`flex-shrink-0 text-xs relative w-5 h-5 md:w-4 md:h-4 flex items-center justify-center cursor-pointer transition-colors ${
                      selectedIds.has(task.id)
                        ? 'bg-accent-blue/20 text-accent-blue border border-accent-blue/40 rounded'
                        : task.ended_at
                          ? 'text-accent-green/50'
                          : selectedTaskId === task.id
                            ? 'text-accent-blue'
                            : 'text-slate-600'
                    }`}
                  >
                    {selectedIds.has(task.id) ? (
                      <svg className="w-3 h-3 md:w-2.5 md:h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : task.ended_at ? '\u2713' : selectedTaskId === task.id ? '\u25CF' : '\u25CB'}
                  </button>
                  <span className="truncate flex-1">{task.title}</span>
                  {!activeGroupId && (() => {
                    const group = groups.find(g => g.id === task.group_id);
                    if (!group) return null;
                    const label = group.name.split(' ')[0];
                    return (
                      <span className="flex-shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-400 dark:text-slate-500 uppercase tracking-wide">
                        {label}
                      </span>
                    );
                  })()}
                  {/* Three-dot menu */}
                  <button
                    onClick={(e) => { e.stopPropagation(); setContextMenu({ taskId: task.id, x: e.clientX, y: e.clientY }); }}
                    className="flex-shrink-0 opacity-60 md:opacity-0 md:group-hover/task:opacity-100 transition-opacity text-slate-500 hover:text-slate-300 px-0.5"
                  >
                    {'\u22EF'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
        {tasks.length > 0 && tasks.length < totalCount && (
          <button
            onClick={() => loadMore()}
            disabled={loading}
            className="w-full mt-2 py-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors disabled:opacity-50"
          >
            {loading ? 'Loading…' : `Load more (${totalCount - tasks.length} remaining)`}
          </button>
        )}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title={
            pendingDelete.kind === 'task'
              ? `Delete "${pendingDelete.title}"?`
              : pendingDelete.kind === 'bulk'
                ? `Delete ${pendingDelete.ids.length} task${pendingDelete.ids.length === 1 ? '' : 's'}?`
                : `Delete "${pendingDelete.name}"?`
          }
          message={
            pendingDelete.kind === 'group'
              ? 'This permanently deletes the group and every task in it, including their voice log entries. This cannot be undone.'
              : 'This also deletes its sub-steps and voice log entries. This cannot be undone.'
          }
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {/* Context menu */}
      {contextMenu && contextTask && (
        <div
          className="fixed z-50 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl py-1 min-w-[120px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => handleMarkDone(contextMenu.taskId)}
            className="w-full text-left px-3 py-1.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            {!contextTask.ended_at ? 'Mark as Done' : 'Reopen'}
          </button>
          <button
            onClick={() => handleDeleteTask(contextMenu.taskId)}
            className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
          >
            Delete
          </button>
        </div>
      )}

      {/* Footer: Reports + Settings */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-white/5 flex-shrink-0 flex items-center gap-3">
        <Link
          to="/app/reports"
          className="p-2 text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-400 transition-colors"
          title="Reports"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="2" y="9" width="3" height="5" rx="0.5" fill="currentColor"/>
            <rect x="6.5" y="5" width="3" height="9" rx="0.5" fill="currentColor"/>
            <rect x="11" y="2" width="3" height="12" rx="0.5" fill="currentColor"/>
          </svg>
        </Link>
        <Link
          to="/app/settings"
          className="p-2 text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-400 transition-colors"
          title="Settings"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M6.5 1L6.15 2.65C5.75 2.8 5.38 3.02 5.05 3.28L3.45 2.65L1.95 5.35L3.3 6.45C3.27 6.63 3.25 6.82 3.25 7C3.25 7.18 3.27 7.37 3.3 7.55L1.95 8.65L3.45 11.35L5.05 10.72C5.38 10.98 5.75 11.2 6.15 11.35L6.5 13H9.5L9.85 11.35C10.25 11.2 10.62 10.98 10.95 10.72L12.55 11.35L14.05 8.65L12.7 7.55C12.73 7.37 12.75 7.18 12.75 7C12.75 6.82 12.73 6.63 12.7 6.45L14.05 5.35L12.55 2.65L10.95 3.28C10.62 3.02 10.25 2.8 9.85 2.65L9.5 1H6.5ZM8 5C6.9 5 6 5.9 6 7C6 8.1 6.9 9 8 9C9.1 9 10 8.1 10 7C10 5.9 9.1 5 8 5Z" fill="currentColor"/>
          </svg>
        </Link>
      </div>
    </div>
  );
}

function formatRecordingDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
