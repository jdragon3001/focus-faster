import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useTasksStore } from '../stores/tasks';
import { useToastStore } from '../stores/toast';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { supabase } from '../lib/supabase';
import { arrayBufferToBase64 } from '../lib/audio-utils';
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

export function TaskList() {
  const { tasks, currentTaskId, statusFilter, searchQuery, groups, activeGroupId, loading } = useTasksStore();
  const { setCurrentTask, setStatusFilter, setActiveGroup, setSearchQuery, fetchTasks, fetchGroups, createTask, createGroup, updateGroup, deleteGroup, updateTask, deleteTask } = useTasksStore();
  const addToast = useToastStore((s) => s.addToast);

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

  // Voice new-task state
  const { isRecording, duration, error: micError, startRecording, stopRecording } = useAudioRecorder();
  const [isTranscribingNewTask, setIsTranscribingNewTask] = useState(false);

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
  }, [statusFilter]);

  const handleCreateTask = async () => {
    const title = newTaskTitle.trim();
    if (!title) return;
    setIsCreating(true);
    const task = await createTask(title, activeGroupId ?? undefined);
    setIsCreating(false);
    if (task) {
      setNewTaskTitle('');
      setCurrentTask(task.id);
      addToast(`Created "${task.title}"`, 'success');
    } else {
      addToast('Failed to create task — check server connection', 'error');
    }
  };

  const handleVoiceNewTask = async () => {
    if (isRecording) {
      const blob = await stopRecording();
      if (blob.size === 0) {
        addToast('No audio captured — try again', 'error');
        return;
      }

      setIsTranscribingNewTask(true);
      const arrayBuffer = await blob.arrayBuffer();
      const base64 = arrayBufferToBase64(arrayBuffer);

      const { data, error: fnError } = await supabase.functions.invoke('new-task', {
        body: { audio: base64, mimeType: blob.type, group_id: activeGroupId ?? undefined },
      });
      setIsTranscribingNewTask(false);

      if (!fnError && data?.task) {
        addToast(`Created "${(data.task as Task).title}"`, 'success');
        setCurrentTask((data.task as Task).id);
        fetchTasks();
      } else {
        addToast(fnError?.message ?? 'Voice task creation failed', 'error');
      }
    } else {
      startRecording();
    }
  };

  const handleContextMenu = (e: React.MouseEvent, taskId: string) => {
    e.preventDefault();
    setContextMenu({ taskId, x: e.clientX, y: e.clientY });
  };

  const handleMarkDone = async (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.status === 'active') {
      await updateTask(taskId, { status: 'completed', ended_at: new Date().toISOString() });
    } else {
      await updateTask(taskId, { status: 'active', ended_at: null });
    }
    setContextMenu(null);
  };

  const handleDeleteTask = async (taskId: string) => {
    await deleteTask(taskId);
    setContextMenu(null);
  };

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
    await Promise.all(ids.map((id) => updateTask(id, { status: 'completed', ended_at: new Date().toISOString() })));
    setSelectedIds(new Set());
    addToast(`Marked ${ids.length} task${ids.length > 1 ? 's' : ''} as done`, 'success');
  }, [selectedIds, updateTask, addToast]);

  const handleBulkDelete = useCallback(async () => {
    const ids = Array.from(selectedIds);
    await Promise.all(ids.map((id) => deleteTask(id)));
    setSelectedIds(new Set());
    addToast(`Deleted ${ids.length} task${ids.length > 1 ? 's' : ''}`, 'success');
  }, [selectedIds, deleteTask, addToast]);

  const grouped = groupTasksByDate(tasks);
  const contextTask = contextMenu ? tasks.find((t) => t.id === contextMenu.taskId) : null;
  const activeGroup = groups.find((g) => g.id === activeGroupId);

  return (
    <div className="w-full md:w-60 flex-shrink-0 flex flex-col bg-slate-50 dark:bg-slate-950 border-r border-slate-200 dark:border-white/5 h-full select-none">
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
                      ? 'text-accent-purple bg-accent-purple/10'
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
                        ? 'bg-accent-purple/10'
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
                            ? 'text-accent-purple'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {g.name}
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditingGroupId(g.id); setEditGroupName(g.name); }}
                      className="opacity-0 group-hover/gitem:opacity-100 text-slate-400 hover:text-accent-purple text-xs transition-opacity ml-1 flex-shrink-0"
                      title="Rename"
                    >
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                      </svg>
                    </button>
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        await deleteGroup(g.id);
                        if (activeGroupId === g.id) setActiveGroup(null);
                      }}
                      className="opacity-0 group-hover/gitem:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity ml-1 flex-shrink-0"
                      title="Delete group"
                    >
                      {'\u2715'}
                    </button>
                  </div>
                ))}
                <div className="border-t border-slate-200 dark:border-white/5 my-1" />
                <div className="px-2 py-1">
                  <input
                    type="text"
                    placeholder="New group..."
                    className="w-full bg-transparent border border-dashed border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded px-2 py-1 text-sm outline-none focus:border-accent-purple/50 transition-colors"
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter') {
                        const name = e.currentTarget.value.trim();
                        if (!name) return;
                        const group = await createGroup(name);
                        if (group) {
                          setActiveGroup(group.id);
                          setGroupDropdownOpen(false);
                        }
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Active/Done toggle */}
          <div className="flex bg-slate-100 dark:bg-slate-800/50 rounded p-0.5 gap-0.5">
            {(['active', 'completed'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-1.5 py-0.5 rounded text-[9px] font-medium transition-colors ${
                  statusFilter === s
                    ? 'bg-white dark:bg-white/10 text-slate-700 dark:text-slate-300 shadow-sm'
                    : 'text-slate-400 dark:text-slate-600 dark:hover:text-slate-500 hover:text-slate-600'
                }`}
              >
                {s === 'active' ? 'Active' : 'Done'}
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
          className="w-full bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1 text-xs outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
        />
      </div>

      {/* Create task bar */}
      <div className="px-4 pb-2">
        <div className="flex items-stretch rounded-md overflow-hidden border border-slate-200 dark:border-white/8 bg-slate-100 dark:bg-slate-800/40">
          {createMode === 'voice' ? (
            <>
              {/* Voice create — primary */}
              <button
                onClick={handleVoiceNewTask}
                disabled={isTranscribingNewTask}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium transition-colors ${
                  isRecording
                    ? 'bg-accent-rose/20 text-accent-rose'
                    : isTranscribingNewTask
                      ? 'text-slate-400 cursor-wait'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                {isRecording ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-accent-rose animate-pulse" />
                    {formatRecordingDuration(duration)} — Tap to finish
                  </>
                ) : isTranscribingNewTask ? (
                  'Creating task...'
                ) : (
                  <>
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
                    </svg>
                    Voice create
                  </>
                )}
              </button>
              {/* Type toggle */}
              <button
                onClick={() => { setCreateMode('type'); setTimeout(() => newTaskInputRef.current?.focus(), 0); }}
                className="flex-shrink-0 px-3 py-2 text-[10px] font-medium text-slate-400 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-400 border-l border-slate-200 dark:border-white/8 transition-colors"
              >
                Type
              </button>
            </>
          ) : (
            <>
              {/* Mic toggle */}
              <button
                onClick={() => setCreateMode('voice')}
                className="flex-shrink-0 px-2.5 py-2 text-slate-400 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-400 border-r border-slate-200 dark:border-white/8 transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
                </svg>
              </button>
              {/* Type input — primary */}
              <div className="flex-1 flex items-center">
                <input
                  ref={newTaskInputRef}
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !isCreating) handleCreateTask(); }}
                  placeholder="New task..."
                  disabled={isCreating}
                  className="w-full bg-transparent text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 px-2 py-2 text-xs outline-none disabled:opacity-50"
                />
              </div>
              {newTaskTitle.trim() && (
                <button
                  onClick={handleCreateTask}
                  disabled={isCreating}
                  className="flex-shrink-0 px-2.5 py-2 text-accent-purple hover:text-accent-purple/80 text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {isCreating ? '...' : '+'}
                </button>
              )}
            </>
          )}
        </div>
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
          {statusFilter === 'active' && (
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
            {statusFilter === 'active' ? 'No tasks yet' : 'No completed tasks'}
            {statusFilter === 'active' && searchQuery === '' && (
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
                  className={`group/task w-full text-left px-2.5 py-1.5 rounded-md text-sm flex items-center gap-2 transition-colors cursor-pointer ${
                    currentTaskId === task.id
                      ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-slate-100'
                      : task.status === 'completed'
                        ? 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                  onClick={() => setCurrentTask(task.id)}
                >
                  {/* Checkbox / status indicator */}
                  <button
                    onClick={(e) => toggleSelect(task.id, e)}
                    className={`flex-shrink-0 text-xs relative w-4 h-4 flex items-center justify-center cursor-pointer transition-colors ${
                      selectedIds.has(task.id)
                        ? 'bg-accent-purple/20 text-accent-purple border border-accent-purple/40 rounded'
                        : task.status === 'completed'
                          ? 'text-accent-green/50'
                          : currentTaskId === task.id
                            ? 'text-accent-purple'
                            : 'text-slate-600'
                    }`}
                  >
                    {selectedIds.has(task.id) ? (
                      <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : task.status === 'completed' ? '\u2713' : currentTaskId === task.id ? '\u25CF' : '\u25CB'}
                  </button>
                  <span className="truncate flex-1">{task.title}</span>
                  {/* Three-dot menu */}
                  <button
                    onClick={(e) => { e.stopPropagation(); setContextMenu({ taskId: task.id, x: e.clientX, y: e.clientY }); }}
                    className="flex-shrink-0 opacity-0 group-hover/task:opacity-100 transition-opacity text-slate-500 hover:text-slate-300 px-0.5"
                  >
                    {'\u22EF'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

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
            {contextTask.status === 'active' ? 'Mark as Done' : 'Reopen'}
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
      <div className="px-4 py-3 border-t border-slate-200 dark:border-white/5 flex-shrink-0 flex items-center gap-2">
        <Link
          to="/reports"
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          title="Reports"
        >
          <svg className="w-[16px] h-[16px]" viewBox="0 0 16 16" fill="currentColor">
            <rect x="2" y="9" width="3" height="5" rx="0.5" />
            <rect x="6.5" y="5" width="3" height="9" rx="0.5" />
            <rect x="11" y="2" width="3" height="12" rx="0.5" />
          </svg>
        </Link>
        <Link
          to="/settings"
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          title="Settings"
        >
          <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.241-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.991l1.004.827c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.992l-1.004-.827a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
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
