import { useEffect, useState, useRef } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { useVoiceCommandStore } from '../stores/voice-command';
import { SubstepList } from './SubstepList';
import { LogTimeline } from './LogTimeline';

interface TaskDetailProps {
  selectedTaskId: string | null;
  onSelectTask: (id: string | null) => void;
}

export function TaskDetail({ selectedTaskId, onSelectTask }: TaskDetailProps) {
  const { tasks, groups, updateTask, deleteTask } = useTasksStore();
  const { fetchTaskDetail, clear } = useTaskDetailStore();
  const completionBehavior = useSettingsStore((s) => s.settings.taskCompletionBehavior as string) || 'completed';
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState('');
  const titleInputRef = useRef<HTMLInputElement>(null);

  const task = tasks.find((t) => t.id === selectedTaskId);

  useEffect(() => {
    useVoiceCommandStore.getState().reset();
    if (selectedTaskId) {
      fetchTaskDetail(selectedTaskId);
    } else {
      clear();
    }
  }, [selectedTaskId, fetchTaskDetail, clear]);

  if (!selectedTaskId || !task) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-muted text-sm">
        Select a task to view details
      </div>
    );
  }

  const handleTitleSave = () => {
    const trimmed = titleValue.trim();
    if (trimmed && trimmed !== task.title) {
      updateTask(task.id, { title: trimmed });
    }
    setEditingTitle(false);
  };

  const handleResumeTask = async () => {
    if (task.ended_at) {
      await updateTask(task.id, { ended_at: null });
    }
  };

  const handleComplete = async () => {
    if (completionBehavior === 'delete') {
      await deleteTask(task.id);
      onSelectTask(null);
    } else {
      await updateTask(task.id, { ended_at: new Date().toISOString() });
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-h-0">
      {/* Mobile back button */}
      <button
        onClick={() => onSelectTask(null)}
        className="md:hidden flex items-center gap-1 px-4 pt-4 text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
        Back
      </button>

      {/* Header: title + Mark Complete / Reopen */}
      <div className="px-6 pt-5 pb-4 flex-shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            {editingTitle ? (
              <input
                ref={titleInputRef}
                value={titleValue}
                onChange={(e) => setTitleValue(e.target.value)}
                onBlur={handleTitleSave}
                onKeyDown={(e) => { if (e.key === 'Enter') handleTitleSave(); if (e.key === 'Escape') setEditingTitle(false); }}
                autoFocus
                className="w-full text-xl font-semibold bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-1.5 text-slate-900 dark:text-slate-100 outline-none focus:border-slate-400 dark:focus:border-slate-500"
              />
            ) : (
              <h2
                onClick={() => { setEditingTitle(true); setTitleValue(task.title); }}
                className="text-xl font-semibold text-slate-900 dark:text-slate-100 cursor-text hover:text-black dark:hover:text-white transition-colors"
              >
                {task.title}
              </h2>
            )}
          </div>
          {!task.ended_at && (
            <button
              onClick={handleComplete}
              className={`flex-shrink-0 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                completionBehavior === 'delete'
                  ? 'bg-red-100 dark:bg-red-900/30 hover:bg-red-200 dark:hover:bg-red-800/40 text-red-600 dark:text-red-400'
                  : 'bg-emerald-100 dark:bg-emerald-900/20 hover:bg-emerald-200 dark:hover:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {completionBehavior === 'delete' ? 'Complete & Delete' : 'Mark Complete'}
            </button>
          )}
          {task.ended_at && (
            <button
              onClick={handleResumeTask}
              className="flex-shrink-0 px-3 py-1 rounded-md bg-accent-purple/15 text-accent-purple hover:bg-accent-purple/25 text-xs font-medium transition-colors"
            >
              Reopen
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium">Group</span>
          <select
            value={task.group_id}
            onChange={(e) => updateTask(task.id, { group_id: e.target.value })}
            className="text-xs bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 rounded px-2 py-0.5 text-slate-700 dark:text-slate-300 outline-none hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Substeps */}
      <div className="px-6 pb-4 flex-shrink-0">
        <h3 className="text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-2">
          Sub-steps
        </h3>
        <SubstepList taskId={task.id} />
      </div>

      {/* Log timeline */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-2">
        <LogTimeline />
      </div>
    </div>
  );
}
