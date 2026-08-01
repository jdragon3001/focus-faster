import { useState, useEffect, useCallback, useRef } from 'react';
import type { Task, Group } from '../shared/types';
import { ipc } from '../lib/ipc';
import { useStore } from '../lib/store';
import { startRecording, stopRecording, cancelRecording } from '../lib/audio';

interface ContextMenu {
  taskId: string;
  isCompleted: boolean;
  x: number;
  y: number;
}

interface TaskRailProps {
  selectedTaskId: string | null;
  onSelectTask: (taskId: string | null) => void;
  onShowSettings: () => void;
  onShowReports: () => void;
}

interface TaskGroup {
  label: string;
  tasks: Task[];
}

function groupTasksByDate(tasks: Task[]): TaskGroup[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);

  const groups = new Map<string, { label: string; sortKey: number; tasks: Task[] }>();

  for (const task of tasks) {
    const d = new Date(task.created_at);
    const taskDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());

    let label: string;
    let sortKey: number;

    if (taskDate.getTime() === today.getTime()) {
      label = 'Today';
      sortKey = 0;
    } else if (taskDate.getTime() === yesterday.getTime()) {
      label = 'Yesterday';
      sortKey = 1;
    } else {
      label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      sortKey = Math.round((today.getTime() - taskDate.getTime()) / 86400000);
    }

    const key = taskDate.toISOString();
    if (!groups.has(key)) {
      groups.set(key, { label, sortKey, tasks: [] });
    }
    groups.get(key)!.tasks.push(task);
  }

  // Sort groups by sortKey (newest first), sort tasks within each group newest-first
  const sorted = [...groups.values()]
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((g) => ({
      label: g.label,
      tasks: g.tasks.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      ),
    }));

  return sorted;
}

export function TaskRail({ selectedTaskId, onSelectTask, onShowSettings, onShowReports }: TaskRailProps) {
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Task[] | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [dragGroupId, setDragGroupId] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<'voice' | 'type'>('voice');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [isVoiceRecording, setIsVoiceRecording] = useState(false);
  const [isVoiceProcessing, setIsVoiceProcessing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceSummary, setVoiceSummary] = useState<string | null>(null);
  const isRailActiveRef = useRef(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const voiceDurationRef = useRef<ReturnType<typeof setInterval>>(undefined);
  const [voiceDuration, setVoiceDuration] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const groupDropdownRef = useRef<HTMLDivElement>(null);
  const newTaskInputRef = useRef<HTMLInputElement>(null);
  const tasks = useStore((s) => s.tasks);
  const storeGroups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);

  // Cleanup recording interval on unmount
  useEffect(() => {
    return () => {
      if (voiceDurationRef.current) clearInterval(voiceDurationRef.current);
    };
  }, []);

  // Auto-clear voice error/summary after 4s
  useEffect(() => {
    if (!voiceError) return;
    const t = setTimeout(() => setVoiceError(null), 4000);
    return () => clearTimeout(t);
  }, [voiceError]);

  useEffect(() => {
    if (!voiceSummary) return;
    const t = setTimeout(() => setVoiceSummary(null), 4000);
    return () => clearTimeout(t);
  }, [voiceSummary]);

  // Listen for voice command results initiated from this button
  useEffect(() => {
    const unsub = ipc.onVoiceCommandResult((data) => {
      if (!isRailActiveRef.current) return;
      isRailActiveRef.current = false;
      setIsVoiceProcessing(false);
      if (data.hasError) {
        const ambiguous = data.operations.find((op) => op.op === 'ambiguous');
        setVoiceError(ambiguous?.detail ?? 'Could not understand the command');
      } else {
        setVoiceSummary(data.summary);
      }
    });
    return unsub;
  }, []);

  const handleCreateTaskTyped = async () => {
    const title = newTaskTitle.trim();
    if (!title) return;
    try {
      await ipc.createTask(title);
      setNewTaskTitle('');
    } catch {
      setVoiceError('Failed to create task.');
    }
  };

  const handleVoiceCancelRecording = () => {
    cancelRecording();
    if (voiceDurationRef.current) clearInterval(voiceDurationRef.current);
    setIsVoiceRecording(false);
    setVoiceDuration(0);
    setVoiceError(null);
    setVoiceSummary(null);
  };

  const handleVoiceCreate = async () => {
    if (isVoiceRecording) {
      if (voiceDurationRef.current) clearInterval(voiceDurationRef.current);
      setIsVoiceRecording(false);
      setIsVoiceProcessing(true);
      setVoiceError(null);
      try {
        const result = await stopRecording();
        if (result.buffer.byteLength < 1024) {
          setIsVoiceProcessing(false);
          return;
        }
        const res = await ipc.submitVoiceCommand(result.buffer, 'create_task');
        if (res.cancelled) {
          // Voice cancel — silently reset
        } else if (res.error) {
          setVoiceError(res.error);
        }
      } catch {
        setVoiceError('Voice command failed.');
      }
      setIsVoiceProcessing(false);
      setVoiceDuration(0);
    } else {
      setVoiceError(null);
      setVoiceSummary(null);
      setVoiceDuration(0);
      try {
        await startRecording();
        isRailActiveRef.current = true;
        setIsVoiceRecording(true);
        voiceDurationRef.current = setInterval(() => setVoiceDuration(d => d + 1), 1000);
      } catch {
        setVoiceError('Microphone access denied.');
      }
    }
  };

  // Close group dropdown on click outside
  useEffect(() => {
    if (!groupDropdownOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (groupDropdownRef.current && !groupDropdownRef.current.contains(e.target as Node)) {
        setGroupDropdownOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setGroupDropdownOpen(false); };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [groupDropdownOpen]);

  const activeGroup = storeGroups.find((g) => g.id === activeGroupId);

  const handleSetActiveGroup = async (groupId: string | null) => {
    await ipc.setActiveGroup(groupId);
    setGroupDropdownOpen(false);
  };

  // Debounced search
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(async () => {
      const results = await ipc.searchTasks(searchQuery.trim());
      setSearchResults(results);
    }, 200);
    return () => { if (searchTimerRef.current) clearTimeout(searchTimerRef.current); };
  }, [searchQuery]);

  // Close context menu on click outside or Escape
  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [contextMenu]);

  const handleToggleComplete = async (taskId: string, isCompleted: boolean) => {
    setContextMenu(null);
    if (!isCompleted) {
      await ipc.updateTask(taskId, { ended_at: new Date().toISOString() });
    } else {
      await ipc.updateTask(taskId, { ended_at: null });
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setContextMenu(null);
    const title = tasks.find((t) => t.id === taskId)?.title;
    const confirmed = await ipc.confirmDestructive({
      message: title ? `Delete “${title}”?` : 'Delete this task?',
      detail: 'Its voice log entries and sub-steps are deleted too. This cannot be undone.',
      confirmLabel: 'Delete',
    });
    if (!confirmed) return;
    await ipc.deleteTask(taskId);
    if (selectedTaskId === taskId) {
      // Select another task or clear selection — read tasks after delete so the
      // list is already stale-free when we update selection
      const remaining = tasks.filter((t) => t.id !== taskId);
      onSelectTask(remaining.length > 0 ? remaining[0].id : null);
    }
  };

  const displayTasks = searchResults !== null ? searchResults : tasks;
  const activeTasks = displayTasks.filter((t) => !t.ended_at);
  const completedTasks = displayTasks.filter((t) => t.ended_at);
  const visibleTasks = showCompleted ? completedTasks : activeTasks;
  const groups = groupTasksByDate(visibleTasks);

  const handleSelectAll = () => {
    const allIds = new Set(visibleTasks.map((t) => t.id));
    setSelectedIds(allIds);
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleDeleteSelected = async () => {
    const idsToDelete = [...selectedIds];
    if (idsToDelete.length === 0) return;
    const confirmed = await ipc.confirmDestructive({
      message: `Delete ${idsToDelete.length} ${idsToDelete.length === 1 ? 'task' : 'tasks'}?`,
      detail: 'Their voice log entries and sub-steps are deleted too. This cannot be undone.',
      confirmLabel: 'Delete',
    });
    if (!confirmed) return;
    for (const id of idsToDelete) {
      await ipc.deleteTask(id);
    }
    setSelectedIds(new Set());
    if (selectedTaskId && idsToDelete.includes(selectedTaskId)) {
      onSelectTask(null);
    }
  };

  const handleMarkSelectedDone = async () => {
    const idsToComplete = [...selectedIds];
    for (const id of idsToComplete) {
      await ipc.updateTask(id, { ended_at: new Date().toISOString() });
    }
    setSelectedIds(new Set());
  };

  const handleDeleteAllVisible = async () => {
    const ids = visibleTasks.map((t) => t.id);
    if (ids.length === 0) return;
    const confirmed = await ipc.confirmDestructive({
      message: `Delete all ${ids.length} ${showCompleted ? 'completed' : 'active'} ${ids.length === 1 ? 'task' : 'tasks'}?`,
      detail: 'Their voice log entries and sub-steps are deleted too. This cannot be undone.',
      confirmLabel: 'Delete All',
    });
    if (!confirmed) return;
    for (const id of ids) {
      await ipc.deleteTask(id);
    }
    setSelectedIds(new Set());
    if (selectedTaskId && ids.includes(selectedTaskId)) {
      onSelectTask(null);
    }
  };

  const toggleSelect = (taskId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  };

  return (
    <div
      className="flex-1 flex flex-col select-none overflow-y-auto relative"
    >
      {/* Title bar drag area */}
      <div
        className="h-7 flex-shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />

      <div className="px-4 pb-2">
        <div className="flex items-center justify-between mb-2">
          {/* Group dropdown */}
          <div className="relative" ref={groupDropdownRef} style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
            <button
              onClick={() => setGroupDropdownOpen(!groupDropdownOpen)}
              className="flex items-center gap-1 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <span className="truncate max-w-[100px]">{activeGroup ? activeGroup.name : 'All Tasks'}</span>
              <svg className="w-3 h-3 text-slate-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {groupDropdownOpen && (
              <div className="absolute top-full left-0 mt-1 z-50 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl py-1 min-w-[160px]">
                <button
                  onClick={() => handleSetActiveGroup(null)}
                  className={`w-full text-left px-3 py-1.5 text-sm transition-colors ${
                    !activeGroupId
                      ? 'text-accent-blue bg-accent-blue/10'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  All Tasks
                </button>
                {storeGroups.filter((g) => !g.is_default).map((g) => (
                  <div
                    key={g.id}
                    draggable={editingGroupId !== g.id}
                    onDragStart={(e) => { e.stopPropagation(); setDragGroupId(g.id); }}
                    onDragEnd={() => setDragGroupId(null)}
                    onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      if (!dragGroupId || dragGroupId === g.id) return;
                      const nonDefault = storeGroups.filter((gr) => !gr.is_default);
                      const fromIdx = nonDefault.findIndex((gr) => gr.id === dragGroupId);
                      const toIdx = nonDefault.findIndex((gr) => gr.id === g.id);
                      if (fromIdx < 0 || toIdx < 0) return;
                      const reordered = [...nonDefault];
                      const [moved] = reordered.splice(fromIdx, 1);
                      reordered.splice(toIdx, 0, moved);
                      for (let i = 0; i < reordered.length; i++) {
                        if (reordered[i].order !== i + 1) {
                          await ipc.updateGroup(reordered[i].id, { order: i + 1 });
                        }
                      }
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
                    <span className="flex-shrink-0 cursor-grab active:cursor-grabbing text-slate-400 dark:text-slate-600 mr-1.5">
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
                          if (name && name !== g.name) await ipc.updateGroup(g.id, { name });
                          setEditingGroupId(null);
                        }}
                        onKeyDown={async (e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            const name = editGroupName.trim();
                            if (name && name !== g.name) await ipc.updateGroup(g.id, { name });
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
                        onClick={() => { handleSetActiveGroup(g.id); setGroupDropdownOpen(false); }}
                        className={`flex-1 text-left text-sm truncate ${
                          activeGroupId === g.id ? 'text-accent-blue' : 'text-slate-700 dark:text-slate-300'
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
                    {/* aria-label because the visible content is only "✕",
                        giving every group's delete button the same name. */}
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!(await ipc.confirmDeleteGroup(g.id, g.name))) return;
                        await ipc.deleteGroup(g.id);
                      }}
                      className="opacity-0 group-hover/gitem:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity ml-1 flex-shrink-0"
                      aria-label={`Delete group ${g.name}`}
                      title="Delete group"
                    >
                      <span aria-hidden="true">{'✕'}</span>
                    </button>
                  </div>
                ))}
                <div className="border-t border-slate-200 dark:border-white/5 my-1" />
                <button
                  onClick={() => { setGroupDropdownOpen(false); onShowSettings(); }}
                  className="w-full text-left px-3 py-1.5 text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                >
                  Manage groups...
                </button>
              </div>
            )}
          </div>
          <div
            className="flex bg-slate-100 dark:bg-slate-800/50 rounded p-0.5 gap-0.5"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <button
              onClick={() => { setShowCompleted(false); setSelectedIds(new Set()); }}
              className={`px-1.5 py-0.5 rounded text-[9px] transition-colors ${
                !showCompleted
                  ? 'bg-white text-slate-700 shadow-sm dark:bg-white/10 dark:text-slate-300'
                  : 'text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-500'
              }`}
            >
              Active
            </button>
            <button
              onClick={() => { setShowCompleted(true); setSelectedIds(new Set()); }}
              className={`px-1.5 py-0.5 rounded text-[9px] transition-colors ${
                showCompleted
                  ? 'bg-white text-slate-700 shadow-sm dark:bg-white/10 dark:text-slate-300'
                  : 'text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-500'
              }`}
            >
              Done
            </button>
          </div>
        </div>
        <input
          type="text"
          placeholder="Search..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-slate-100 border border-slate-200 text-slate-700 placeholder:text-slate-400 dark:bg-slate-800/50 dark:border-white/5 dark:text-slate-300 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1 text-xs outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        />
      </div>

      {/* Create task bar */}
      <div className="px-4 pb-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {createMode === 'voice' ? (
          <div className="flex items-center gap-1.5">
            <button
              onClick={voiceSummary ? () => setVoiceSummary(null) : handleVoiceCreate}
              disabled={isVoiceProcessing}
              className={`flex-1 flex items-center justify-center gap-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
                voiceSummary
                  ? 'bg-accent-green/15 text-accent-green'
                  : isVoiceRecording
                    ? 'bg-accent-rose/15 text-accent-rose hover:bg-accent-rose/25'
                    : isVoiceProcessing
                      ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 cursor-wait'
                      : 'bg-accent-blue/10 text-accent-blue hover:bg-accent-blue/20'
              }`}
            >
              {voiceSummary ? (
                <>
                  <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="truncate">{voiceSummary}</span>
                </>
              ) : isVoiceRecording ? (
                <>
                  <span className="w-2 h-2 rounded-sm bg-accent-rose animate-pulse" />
                  <span>{voiceDuration}s — tap to stop</span>
                  <span
                    role="button"
                    onClick={(e) => { e.stopPropagation(); handleVoiceCancelRecording(); }}
                    className="ml-0.5 text-accent-rose/50 hover:text-accent-rose text-[10px] cursor-pointer"
                  >
                    cancel
                  </span>
                </>
              ) : isVoiceProcessing ? (
                <>
                  <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Processing...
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
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateTaskTyped(); }}
              className="flex-1 min-w-0 bg-slate-100 border border-slate-200 text-slate-700 placeholder:text-slate-400 dark:bg-slate-800/50 dark:border-white/5 dark:text-slate-300 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1 text-xs outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
            />
            {newTaskTitle.trim() && (
              <button
                onClick={handleCreateTaskTyped}
                className="flex-shrink-0 p-1.5 text-accent-blue hover:text-accent-blue/80 transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </button>
            )}
          </div>
        )}
        {voiceError && (
          <div className="mt-1 text-[10px] text-accent-rose">{voiceError}</div>
        )}
      </div>

      {/* Bulk actions bar — shown when any tasks are selected */}
      {selectedIds.size > 0 && visibleTasks.length > 0 && (
        <div
          className="px-4 pb-2 flex items-center gap-2"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <button
            onClick={selectedIds.size === visibleTasks.length ? handleDeselectAll : handleSelectAll}
            className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
          >
            {selectedIds.size === visibleTasks.length ? 'Deselect All' : 'Select All'}
          </button>
          {!showCompleted && (
            <button
              onClick={handleMarkSelectedDone}
              className="text-[10px] text-accent-green/70 hover:text-accent-green transition-colors"
            >
              Mark Done ({selectedIds.size})
            </button>
          )}
          <button
            onClick={handleDeleteSelected}
            className="text-[10px] text-red-500/70 hover:text-red-400 transition-colors"
          >
            Delete Selected ({selectedIds.size})
          </button>
          <button
            onClick={handleDeleteAllVisible}
            className="text-[10px] text-red-500/50 hover:text-red-400 transition-colors ml-auto"
          >
            Delete All
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {groups.map((group) => (
          <div key={group.label} className="mb-3">
            <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-600 font-medium">
              {group.label}
            </div>
            {group.tasks.map((task) => {
              const isSelected = task.id === selectedTaskId;
              const isCompleted = !!task.ended_at;

              return (
                <button
                  key={task.id}
                  onClick={() => onSelectTask(task.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ taskId: task.id, isCompleted, x: e.clientX, y: e.clientY });
                  }}
                  className={`group/task w-full text-left px-2.5 py-1.5 rounded-md text-sm flex items-center gap-2 transition-colors ${
                    isSelected
                      ? 'bg-slate-200 text-slate-900 dark:bg-white/10 dark:text-slate-100'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200'
                  }`}
                  style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                >
                  <span
                    className="flex-shrink-0 text-xs relative w-4 h-4 flex items-center justify-center cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelect(task.id);
                    }}
                  >
                    {/* Checkbox — visible on hover or when selected.
                        onChange does the toggling so keyboard users can select
                        (it was a no-op, leaving the control inert unless clicked);
                        the click is stopped so the wrapper's handler doesn't
                        toggle a second time and cancel it out. */}
                    <input
                      type="checkbox"
                      checked={selectedIds.has(task.id)}
                      aria-label={`Select ${task.title}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelect(task.id)}
                      className={`absolute inset-0 m-auto w-3 h-3 accent-slate-500 cursor-pointer transition-opacity ${
                        selectedIds.has(task.id) ? 'opacity-100' : 'opacity-0 group-hover/task:opacity-100'
                      }`}
                    />
                    {/* Status icon — hidden on hover or when selected. Decorative,
                        and stacked over the checkbox: without pointer-events-none
                        it swallowed every click aimed at the checkbox, because
                        opacity-0 hides an element without disabling hit-testing. */}
                    <span className={`pointer-events-none transition-opacity ${
                      selectedIds.has(task.id) ? 'opacity-0' : 'group-hover/task:opacity-0'
                    }`}>
                      {isCompleted ? (
                        <span className="text-accent-green/50">&#10003;</span>
                      ) : (
                        <span className="text-slate-600">&#9675;</span>
                      )}
                    </span>
                  </span>
                  <span
                    className={`truncate flex-1 ${
                      isCompleted ? 'text-slate-500' : ''
                    }`}
                  >
                    {task.title}
                  </span>
                  {!activeGroupId && (() => {
                    const g = storeGroups.find((gr) => gr.id === task.group_id);
                    if (!g) return null;
                    const label = g.name.split(' ')[0].toUpperCase();
                    return (
                      <span className="flex-shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-slate-500 tracking-wide">
                        {label}
                      </span>
                    );
                  })()}
                  <span
                    className="flex-shrink-0 opacity-0 group-hover/task:opacity-100 transition-opacity text-slate-500 hover:text-slate-300 px-0.5"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = (e.target as HTMLElement).getBoundingClientRect();
                      setContextMenu({ taskId: task.id, isCompleted, x: rect.right, y: rect.bottom });
                    }}
                    title="More options"
                  >
                    &#8943;
                  </span>
                </button>
              );
            })}
          </div>
        ))}

        {visibleTasks.length === 0 && (
          <div className="px-2 py-4 text-xs text-slate-600 text-center">
            {searchQuery.trim()
              ? 'No matching tasks'
              : showCompleted
              ? 'No completed tasks'
              : 'No tasks yet'}
          </div>
        )}
      </div>

      {/* Footer: Reports + Settings */}
      <div
        className="px-4 py-3 border-t border-slate-200 dark:border-white/5 flex-shrink-0 flex items-center gap-3"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <button
          onClick={onShowReports}
          className="text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-400 transition-colors"
          title="Reports"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="2" y="9" width="3" height="5" rx="0.5" fill="currentColor"/>
            <rect x="6.5" y="5" width="3" height="9" rx="0.5" fill="currentColor"/>
            <rect x="11" y="2" width="3" height="12" rx="0.5" fill="currentColor"/>
          </svg>
        </button>
        <button
          onClick={onShowSettings}
          className="text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-400 transition-colors"
          title="Settings"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M6.5 1L6.15 2.65C5.75 2.8 5.38 3.02 5.05 3.28L3.45 2.65L1.95 5.35L3.3 6.45C3.27 6.63 3.25 6.82 3.25 7C3.25 7.18 3.27 7.37 3.3 7.55L1.95 8.65L3.45 11.35L5.05 10.72C5.38 10.98 5.75 11.2 6.15 11.35L6.5 13H9.5L9.85 11.35C10.25 11.2 10.62 10.98 10.95 10.72L12.55 11.35L14.05 8.65L12.7 7.55C12.73 7.37 12.75 7.18 12.75 7C12.75 6.82 12.73 6.63 12.7 6.45L14.05 5.35L12.55 2.65L10.95 3.28C10.62 3.02 10.25 2.8 9.85 2.65L9.5 1H6.5ZM8 5C6.9 5 6 5.9 6 7C6 8.1 6.9 9 8 9C9.1 9 10 8.1 10 7C10 5.9 9.1 5 8 5Z" fill="currentColor"/>
          </svg>
        </button>
      </div>

      {/* Context menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          className="fixed z-50 bg-white border border-slate-200 shadow-lg dark:bg-slate-800 dark:border-slate-700 rounded-md shadow-xl py-1 min-w-[120px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            className="w-full text-left px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 transition-colors"
            onClick={() => handleToggleComplete(contextMenu.taskId, contextMenu.isCompleted)}
          >
            {contextMenu.isCompleted ? 'Reopen' : 'Mark as Done'}
          </button>
          <button
            className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
            onClick={() => handleDeleteTask(contextMenu.taskId)}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
