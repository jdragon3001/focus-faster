import { useEffect, useState, useRef } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { SubstepList } from './SubstepList';
import { LogTimeline } from './LogTimeline';
import { RecordButton } from './RecordButton';

function formatDurationMs(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function TaskDetail() {
  const { currentTaskId, tasks, updateTask, deleteTask, setCurrentTask } = useTasksStore();
  const { activeSession, sessions, fetchTaskDetail, clear, startSession, endSession } = useTaskDetailStore();
  const completionBehavior = useSettingsStore((s) => s.settings.taskCompletionBehavior as string) || 'completed';
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState('');
  const [sessionElapsed, setSessionElapsed] = useState(0);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const task = tasks.find((t) => t.id === currentTaskId);

  useEffect(() => {
    if (currentTaskId) {
      fetchTaskDetail(currentTaskId);
    } else {
      clear();
    }
  }, [currentTaskId, fetchTaskDetail, clear]);

  // Live session timer
  useEffect(() => {
    if (!activeSession) {
      setSessionElapsed(0);
      return;
    }
    const update = () => {
      const elapsed = Date.now() - new Date(activeSession.started_at).getTime();
      setSessionElapsed(elapsed);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [activeSession]);

  // Total time across all sessions
  const totalTimeMs = sessions.reduce((acc, s) => {
    const end = s.ended_at ? new Date(s.ended_at).getTime() : Date.now();
    return acc + (end - new Date(s.started_at).getTime());
  }, 0);

  if (!currentTaskId || !task) {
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

  const handleStartSession = async () => {
    await startSession(task.id);
  };

  const handleEndSession = async () => {
    if (activeSession) {
      await endSession(activeSession.id);
    }
  };

  const handleResumeTask = async () => {
    // End existing session if any
    if (activeSession) {
      await endSession(activeSession.id);
    }
    // Reactivate if completed
    if (task.status === 'completed') {
      await updateTask(task.id, { status: 'active', ended_at: null });
    }
    // Start new session
    await startSession(task.id);
  };

  const handleComplete = async () => {
    // End active session first
    if (activeSession) {
      await endSession(activeSession.id);
    }
    if (completionBehavior === 'delete') {
      await deleteTask(task.id);
      setCurrentTask(null);
    } else {
      await updateTask(task.id, { status: 'completed', ended_at: new Date().toISOString() });
    }
  };

  const handleDelete = async () => {
    await deleteTask(task.id);
    setCurrentTask(null);
  };

  return (
    <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-h-0">
      {/* Title + time info */}
      <div className="px-6 pt-5 pb-4">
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
        <div className="mt-1 text-xs text-slate-500">
          {activeSession && (
            <span>Session: {formatDurationMs(sessionElapsed)} &middot; </span>
          )}
          <span>Total: {formatDurationMs(totalTimeMs)}</span>
        </div>
      </div>

      {/* Substeps */}
      <div className="px-6 pb-4">
        <SubstepList taskId={task.id} />
      </div>

      {/* Divider */}
      <div className="mx-6 border-t border-slate-200 dark:border-white/5" />

      {/* Log label */}
      <div className="px-6 pt-4 pb-2">
        <span className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">Log</span>
      </div>

      {/* Log timeline */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-2">
        <LogTimeline />
      </div>

      {/* Actions footer */}
      <div className="px-6 py-4 border-t border-slate-200 dark:border-white/5 flex gap-3 items-center">
        {task.status === 'active' ? (
          activeSession ? (
            <>
              <RecordButton taskId={task.id} sessionId={activeSession.id} />
              <button
                onClick={handleEndSession}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 text-sm font-medium transition-colors"
              >
                End Session
              </button>
              <div className="flex-1" />
              <button
                onClick={handleComplete}
                className={`px-4 py-2 rounded-lg text-sm transition-colors ${
                  completionBehavior === 'delete'
                    ? 'bg-red-900/20 hover:bg-red-900/30 text-red-400 hover:text-red-300'
                    : 'bg-slate-800 hover:bg-accent-rose/20 text-slate-400 hover:text-accent-rose'
                }`}
              >
                {completionBehavior === 'delete' ? 'Complete & Delete' : 'Mark Complete'}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={handleResumeTask}
                className="px-4 py-2 rounded-lg bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 text-sm font-medium transition-colors"
              >
                Resume Task
              </button>
              <div className="flex-1" />
              <button
                onClick={handleComplete}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  completionBehavior === 'delete'
                    ? 'bg-red-900/20 hover:bg-red-900/30 text-red-400 hover:text-red-300'
                    : 'bg-accent-green/10 text-accent-green hover:bg-accent-green/20'
                }`}
              >
                {completionBehavior === 'delete' ? 'Complete & Delete' : 'Complete'}
              </button>
            </>
          )
        ) : (
          <>
            <button
              onClick={handleResumeTask}
              className="px-4 py-2 rounded-lg bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 text-sm font-medium transition-colors"
            >
              Reopen Task
            </button>
            <div className="flex-1" />
            <button
              onClick={handleDelete}
              className="px-4 py-2 rounded-lg bg-red-900/30 hover:bg-red-800/40 text-red-400 hover:text-red-300 text-sm font-medium transition-colors"
            >
              Delete
            </button>
          </>
        )}
      </div>
    </div>
  );
}
