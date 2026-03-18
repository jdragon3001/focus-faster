import { useState, useEffect, useRef, useCallback } from 'react';
import type { Task, Session } from '../shared/types';
import { ipc } from '../lib/ipc';
import { useStore } from '../lib/store';
import { SubstepList } from './SubstepList';
import { LogTimeline } from './LogTimeline';

interface TaskDetailProps {
  taskId: string;
}

function formatDurationMs(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function TaskDetail({ taskId }: TaskDetailProps) {
  const [task, setTask] = useState<Task | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [sessionElapsed, setSessionElapsed] = useState(0);
  const [completionBehavior, setCompletionBehavior] = useState<'completed' | 'delete'>('completed');
  const titleInputRef = useRef<HTMLInputElement>(null);

  const currentTaskId = useStore((s) => s.currentTaskId);
  const activeSession = useStore((s) => s.activeSession);

  const isCurrentTask = taskId === currentTaskId;
  const hasActiveSession = isCurrentTask && activeSession !== null;

  const fetchData = useCallback(async () => {
    const [tasks, sessionData] = await Promise.all([
      ipc.getTasks(),
      ipc.getSessions(taskId),
    ]);
    const found = tasks.find((t) => t.id === taskId) || null;
    setTask(found);
    setSessions(sessionData);
  }, [taskId]);

  useEffect(() => {
    fetchData();
    ipc.getSettings().then((s) => setCompletionBehavior(s.taskCompletionBehavior));
    const unsub = ipc.onStateUpdate(() => {
      fetchData();
      ipc.getSettings().then((s) => setCompletionBehavior(s.taskCompletionBehavior));
    });
    return unsub;
  }, [fetchData]);

  // Listen for data-changed events to refresh sessions
  useEffect(() => {
    const unsub = ipc.onDataChanged((data) => {
      if (data.taskId === taskId && (data.type === 'sessions' || data.type === 'log-entries')) {
        fetchData();
      }
    });
    return unsub;
  }, [taskId, fetchData]);

  // Live session timer
  useEffect(() => {
    if (!hasActiveSession || !activeSession) {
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
  }, [hasActiveSession, activeSession]);

  // Calculate total time across all sessions
  const totalTimeMs = sessions.reduce((acc, s) => {
    const end = s.ended_at ? new Date(s.ended_at).getTime() : Date.now();
    return acc + (end - new Date(s.started_at).getTime());
  }, 0);

  const handleStartEditTitle = () => {
    if (!task) return;
    setIsEditingTitle(true);
    setTitleDraft(task.title);
    setTimeout(() => titleInputRef.current?.select(), 0);
  };

  const handleSaveTitle = async () => {
    setIsEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && task && trimmed !== task.title) {
      await ipc.updateTask(task.id, { title: trimmed });
      fetchData();
    }
  };

  const handleEndSession = async () => {
    if (activeSession) {
      await ipc.endSession(activeSession.id);
    }
  };

  const handleMarkComplete = async () => {
    if (!task) return;
    if (activeSession) {
      await ipc.endSession(activeSession.id);
    }
    const settings = await ipc.getSettings();
    if (settings.taskCompletionBehavior === 'delete') {
      await ipc.deleteTask(task.id);
    } else {
      await ipc.updateTask(task.id, {
        status: 'completed',
        ended_at: new Date().toISOString(),
      });
    }
  };

  const handleResumeTask = async () => {
    if (!task) return;
    // End existing session if there is one
    if (activeSession) {
      await ipc.endSession(activeSession.id);
    }
    // If task was completed, reactivate it
    if (task.status === 'completed') {
      await ipc.updateTask(task.id, { status: 'active', ended_at: null });
    }
    await ipc.setCurrentTask(task.id);
    await ipc.startSession(task.id);
  };

  if (!task) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-500 text-sm select-none">
        Loading...
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-slate-900">
      {/* Title bar drag area */}
      <div
        className="h-7 flex-shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />

      {/* Header */}
      <div className="px-6 pb-4 flex-shrink-0">
        {isEditingTitle ? (
          <input
            ref={titleInputRef}
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={handleSaveTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveTitle();
              if (e.key === 'Escape') setIsEditingTitle(false);
            }}
            className="w-full text-xl font-semibold bg-slate-100 border border-slate-300 rounded-md px-3 py-1.5 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100 outline-none focus:border-slate-400 dark:focus:border-slate-500"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          />
        ) : (
          <h1
            onClick={handleStartEditTitle}
            className="text-xl font-semibold text-slate-900 dark:text-slate-100 cursor-text hover:text-black dark:hover:text-white transition-colors"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            {task.title}
          </h1>
        )}

        <div className="mt-1 text-xs text-slate-500">
          {hasActiveSession && (
            <span>Session: {formatDurationMs(sessionElapsed)} &middot; </span>
          )}
          <span>Total: {formatDurationMs(totalTimeMs)}</span>
        </div>
      </div>

      {/* Substeps section */}
      <div className="px-6 pb-4 flex-shrink-0">
        <h3 className="text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-2">
          Sub-steps
        </h3>
        <SubstepList taskId={taskId} />
      </div>

      {/* Divider */}
      <div className="mx-6 border-t border-slate-200 dark:border-white/5" />

      {/* Log section */}
      <div className="px-6 pt-4 pb-2 flex-shrink-0">
        <h3 className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">
          Log
        </h3>
      </div>
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-2">
        <LogTimeline taskId={taskId} />
      </div>

      {/* Action buttons */}
      <div className="px-6 py-4 border-t border-slate-200 dark:border-white/5 flex gap-3 flex-shrink-0">
        {hasActiveSession ? (
          <>
            <button
              onClick={handleEndSession}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-300 text-sm transition-colors"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              End Session
            </button>
            <button
              onClick={handleMarkComplete}
              className={`px-4 py-2 rounded-lg text-sm transition-colors ${
                completionBehavior === 'delete'
                  ? 'bg-red-900/30 hover:bg-red-800/40 text-red-400 hover:text-red-300'
                  : 'bg-slate-800 hover:bg-accent-rose/20 text-slate-400 hover:text-accent-rose'
              }`}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              {completionBehavior === 'delete' ? 'Complete & Delete' : 'Mark Complete'}
            </button>
          </>
        ) : (
          <button
            onClick={handleResumeTask}
            className="px-4 py-2 rounded-lg bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 text-sm font-medium transition-colors"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            {task.status === 'completed' ? 'Reopen Task' : 'Resume Task'}
          </button>
        )}
      </div>
    </div>
  );
}
