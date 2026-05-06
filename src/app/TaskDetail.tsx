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

function sessionDurationMs(session: Session): number {
  const start = new Date(session.started_at).getTime();
  if (session.ended_at) {
    return Math.max(0, new Date(session.ended_at).getTime() - start);
  }
  // Cap open sessions at last heartbeat so time only counts while present.
  const capIso = session.last_heartbeat_at ?? session.started_at;
  return Math.max(0, new Date(capIso).getTime() - start);
}

const HEARTBEAT_INTERVAL_MS = 15_000;

function isPresent(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState === 'visible' && document.hasFocus();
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
  const storeGroups = useStore((s) => s.groups);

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

  // Total time across all sessions — caps open sessions at last_heartbeat_at
  // so the app being left open without focus doesn't inflate time.
  const totalTimeMs = sessions.reduce((acc, s) => acc + sessionDurationMs(s), 0);

  // Presence-based session lifecycle: start when viewing an active task,
  // end on unmount / task switch. The main process sweeper closes idle.
  useEffect(() => {
    if (!task || task.status !== 'active') return;
    if (!isCurrentTask) return;
    let cancelled = false;
    let startedId: string | null = null;

    (async () => {
      if (activeSession && activeSession.task_id === task.id) {
        startedId = activeSession.id;
        return;
      }
      const session = await ipc.startSession(task.id);
      if (cancelled && session) {
        void ipc.endSession(session.id);
        return;
      }
      if (session) startedId = session.id;
    })();

    return () => {
      cancelled = true;
      if (startedId) void ipc.endSession(startedId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, task?.status, isCurrentTask]);

  // Heartbeat while the active session is live and window is present.
  useEffect(() => {
    if (!activeSession) return;
    const ping = () => {
      if (!isPresent()) return;
      void ipc.sessionHeartbeat(activeSession.id);
    };
    ping();
    const interval = window.setInterval(ping, HEARTBEAT_INTERVAL_MS);
    const onVis = () => ping();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis);
    };
  }, [activeSession?.id]);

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

  const handleMarkComplete = async () => {
    if (!task) return;
    // Presence-based session effect handles ending on status change.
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
    if (task.status === 'completed') {
      await ipc.updateTask(task.id, { status: 'active', ended_at: null });
    }
    await ipc.setCurrentTask(task.id);
    // Session starts automatically via presence effect.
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
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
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
          </div>
          {task.status === 'active' && (
            <button
              onClick={handleMarkComplete}
              className={`flex-shrink-0 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                completionBehavior === 'delete'
                  ? 'bg-red-100 dark:bg-red-900/30 hover:bg-red-200 dark:hover:bg-red-800/40 text-red-600 dark:text-red-400'
                  : 'bg-emerald-100 dark:bg-emerald-900/20 hover:bg-emerald-200 dark:hover:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
              }`}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              {completionBehavior === 'delete' ? 'Complete & Delete' : 'Mark Complete'}
            </button>
          )}
          {task.status === 'completed' && (
            <button
              onClick={handleResumeTask}
              className="flex-shrink-0 px-3 py-1 rounded-md bg-accent-purple/15 text-accent-purple hover:bg-accent-purple/25 text-xs font-medium transition-colors"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              Reopen
            </button>
          )}
        </div>

        <div className="mt-1 text-xs text-slate-500">
          {hasActiveSession && (
            <span>Session: {formatDurationMs(sessionElapsed)} &middot; </span>
          )}
          <span>Total: {formatDurationMs(totalTimeMs)}</span>
        </div>
        <div className="mt-2 flex items-center gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <span className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium">Group</span>
          <select
            value={task.group_id ?? ''}
            onChange={async (e) => {
              await ipc.updateTask(taskId, { group_id: e.target.value });
              fetchData();
            }}
            className="text-xs bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 rounded px-2 py-0.5 text-slate-700 dark:text-slate-300 outline-none hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer"
          >
            {storeGroups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Substeps section */}
      <div className="px-6 pb-4 flex-shrink-0">
        <h3 className="text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-2">
          Sub-steps
        </h3>
        <SubstepList taskId={taskId} />
      </div>

      {/* Log timeline */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-2">
        <LogTimeline taskId={taskId} />
      </div>
    </div>
  );
}
