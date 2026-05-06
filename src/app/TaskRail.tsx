import { useState, useEffect, useCallback, useRef } from 'react';
import type { Task, Group } from '../shared/types';
import { ipc } from '../lib/ipc';
import { useStore } from '../lib/store';

interface ContextMenu {
  taskId: string;
  status: 'active' | 'completed';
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
  const searchTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const menuRef = useRef<HTMLDivElement>(null);
  const groupDropdownRef = useRef<HTMLDivElement>(null);
  const currentTaskId = useStore((s) => s.currentTaskId);
  const tasks = useStore((s) => s.tasks);
  const storeGroups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);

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

  const handleToggleComplete = async (taskId: string, currentStatus: 'active' | 'completed') => {
    setContextMenu(null);
    if (currentStatus === 'active') {
      await ipc.updateTask(taskId, { status: 'completed', ended_at: new Date().toISOString() });
    } else {
      await ipc.updateTask(taskId, { status: 'active', ended_at: null });
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setContextMenu(null);
    await ipc.deleteTask(taskId);
    if (selectedTaskId === taskId) {
      // Select another task or clear selection — read tasks after delete so the
      // list is already stale-free when we update selection
      const remaining = tasks.filter((t) => t.id !== taskId);
      onSelectTask(remaining.length > 0 ? remaining[0].id : null);
    }
  };

  const displayTasks = searchResults !== null ? searchResults : tasks;
  const activeTasks = displayTasks.filter((t) => t.status === 'active');
  const completedTasks = displayTasks.filter((t) => t.status === 'completed');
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
      await ipc.updateTask(id, { status: 'completed', ended_at: new Date().toISOString() });
    }
    setSelectedIds(new Set());
  };

  const handleDeleteAllVisible = async () => {
    const ids = visibleTasks.map((t) => t.id);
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
                      ? 'text-accent-purple bg-accent-purple/10'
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
                        ? 'bg-accent-purple/10'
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
                          activeGroupId === g.id ? 'text-accent-purple' : 'text-slate-700 dark:text-slate-300'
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
                        await ipc.deleteGroup(g.id);
                      }}
                      className="opacity-0 group-hover/gitem:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity ml-1 flex-shrink-0"
                      title="Delete group"
                    >
                      {'✕'}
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
              const isCurrent = task.id === currentTaskId;
              const isSelected = task.id === selectedTaskId;
              const isCompleted = task.status === 'completed';

              return (
                <button
                  key={task.id}
                  onClick={() => onSelectTask(task.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ taskId: task.id, status: task.status, x: e.clientX, y: e.clientY });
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
                    {/* Checkbox — visible on hover or when selected */}
                    <input
                      type="checkbox"
                      checked={selectedIds.has(task.id)}
                      onChange={() => {}}
                      className={`absolute inset-0 m-auto w-3 h-3 accent-slate-500 cursor-pointer transition-opacity ${
                        selectedIds.has(task.id) ? 'opacity-100' : 'opacity-0 group-hover/task:opacity-100'
                      }`}
                    />
                    {/* Status icon — hidden on hover or when selected */}
                    <span className={`transition-opacity ${
                      selectedIds.has(task.id) ? 'opacity-0' : 'group-hover/task:opacity-0'
                    }`}>
                      {isCompleted ? (
                        <span className="text-accent-green/50">&#10003;</span>
                      ) : isCurrent ? (
                        <span className="text-accent-purple">&#9679;</span>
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
                  <span
                    className="flex-shrink-0 opacity-0 group-hover/task:opacity-100 transition-opacity text-slate-500 hover:text-slate-300 px-0.5"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = (e.target as HTMLElement).getBoundingClientRect();
                      setContextMenu({ taskId: task.id, status: task.status, x: rect.right, y: rect.bottom });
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
            onClick={() => handleToggleComplete(contextMenu.taskId, contextMenu.status)}
          >
            {contextMenu.status === 'active' ? 'Mark as Done' : 'Reopen'}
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
