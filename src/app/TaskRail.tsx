import { useState, useEffect, useCallback } from 'react';
import type { Task } from '../shared/types';
import { ipc } from '../lib/ipc';
import { useStore } from '../lib/store';

interface TaskRailProps {
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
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

export function TaskRail({ selectedTaskId, onSelectTask }: TaskRailProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const currentTaskId = useStore((s) => s.currentTaskId);

  const fetchTasks = useCallback(async () => {
    const data = await ipc.getTasks();
    setTasks(data);
  }, []);

  useEffect(() => {
    fetchTasks();
    // Subscribe to state updates to refresh task list
    const unsub = ipc.onStateUpdate(() => {
      fetchTasks();
    });
    return unsub;
  }, [fetchTasks]);

  const groups = groupTasksByDate(tasks);

  return (
    <div
      className="flex-1 flex flex-col select-none overflow-y-auto"
    >
      {/* Title bar drag area */}
      <div
        className="h-7 flex-shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />

      <div className="px-4 pb-2">
        <h2 className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">
          Tasks
        </h2>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {groups.map((group) => (
          <div key={group.label} className="mb-3">
            <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-slate-600 font-medium">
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
                  className={`w-full text-left px-2.5 py-1.5 rounded-md text-sm flex items-center gap-2 transition-colors ${
                    isSelected
                      ? 'bg-white/10 text-slate-100'
                      : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                  }`}
                  style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                >
                  <span
                    className="flex-shrink-0 text-xs cursor-pointer hover:opacity-70 transition-opacity"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isCompleted) {
                        ipc.setCurrentTask(isCurrent ? null : task.id);
                      }
                    }}
                    title={isCurrent ? 'Unset active task' : 'Set as active task'}
                  >
                    {isCompleted ? (
                      <span className="text-accent-green/50">&#10003;</span>
                    ) : isCurrent ? (
                      <span className="text-accent-purple">&#9679;</span>
                    ) : (
                      <span className="text-slate-600">&#9675;</span>
                    )}
                  </span>
                  <span
                    className={`truncate ${
                      isCompleted ? 'text-slate-500' : ''
                    }`}
                  >
                    {task.title}
                  </span>
                </button>
              );
            })}
          </div>
        ))}

        {tasks.length === 0 && (
          <div className="px-2 py-4 text-xs text-slate-600 text-center">
            No tasks yet
          </div>
        )}
      </div>
    </div>
  );
}
