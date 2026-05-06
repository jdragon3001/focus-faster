import { useEffect, useState, useRef } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { useSessionHeartbeat } from '../hooks/useSessionHeartbeat';
import { SubstepList } from './SubstepList';
import { LogTimeline } from './LogTimeline';
import { LogComposer } from './LogComposer';

function formatDurationMs(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function sessionDurationMs(session: { started_at: string; ended_at: string | null; last_heartbeat_at: string | null }): number {
  const start = new Date(session.started_at).getTime();
  if (session.ended_at) {
    return Math.max(0, new Date(session.ended_at).getTime() - start);
  }
  // For open sessions, cap at last heartbeat so time only counts while
  // the user was actually present. Falls back to started_at if missing.
  const capIso = session.last_heartbeat_at ?? session.started_at;
  return Math.max(0, new Date(capIso).getTime() - start);
}

export function TaskDetail() {
  const { currentTaskId, tasks, groups, updateTask, deleteTask, setCurrentTask } = useTasksStore();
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

  // Presence-based session lifecycle: start a session when viewing an active
  // task, end it on unmount / task switch. The useSessionHeartbeat hook
  // handles visibility pings, and the server sweeper closes anything idle.
  useEffect(() => {
    if (!task || task.status !== 'active') return;
    let cancelled = false;
    let startedSessionId: string | null = null;

    (async () => {
      const current = useTaskDetailStore.getState().activeSession;
      if (current && current.task_id === task.id) {
        startedSessionId = current.id;
        return;
      }
      const session = await startSession(task.id);
      if (cancelled) {
        // Switched away before it came back — end it immediately.
        if (session) void endSession(session.id);
        return;
      }
      if (session) startedSessionId = session.id;
    })();

    return () => {
      cancelled = true;
      if (startedSessionId) {
        void endSession(startedSessionId);
      }
    };
    // We intentionally depend only on task.id + status so we don't churn the
    // session on unrelated store updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, task?.status]);

  // Heartbeat while the active session is live.
  useSessionHeartbeat(activeSession?.id ?? null);

  // Live session timer — ticks while present.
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

  // Total time across all sessions — caps open sessions at last_heartbeat_at
  // so tabs/apps left open don't inflate the number.
  const totalTimeMs = sessions.reduce((acc, s) => acc + sessionDurationMs(s), 0);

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

  const handleResumeTask = async () => {
    // Flipping status back to 'active' triggers the presence-based session
    // effect above, which starts a fresh session automatically.
    if (task.status === 'completed') {
      await updateTask(task.id, { status: 'active', ended_at: null });
    }
  };

  const handleComplete = async () => {
    // The session effect cleanup will end the active session automatically
    // when status flips or the component unmounts.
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
      {/* Mobile back button */}
      <button
        onClick={() => setCurrentTask(null)}
        className="md:hidden flex items-center gap-1 px-4 pt-4 text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
        Back
      </button>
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
      <div className="px-6 pb-4">
        <SubstepList taskId={task.id} />
      </div>

      {/* Log timeline */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-2">
        <LogTimeline />
      </div>

      {/* Composer + actions footer */}
      <div
        className="px-4 md:px-6 py-3 border-t border-slate-200 dark:border-white/5 flex flex-col gap-2"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
      >
        {task.status === 'active' && (
          <LogComposer taskId={task.id} />
        )}
        <div className="flex gap-2 items-center flex-wrap">
          {task.status === 'active' ? (
            <>
              <div className="flex-1" />
              <button
                onClick={handleComplete}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  completionBehavior === 'delete'
                    ? 'bg-red-100 dark:bg-red-900/20 hover:bg-red-200 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400'
                    : 'bg-emerald-100 dark:bg-accent-green/10 text-emerald-700 dark:text-accent-green hover:bg-emerald-200 dark:hover:bg-accent-green/20'
                }`}
              >
                {completionBehavior === 'delete' ? 'Complete & Delete' : 'Mark Complete'}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={handleResumeTask}
                className="px-3 py-1.5 rounded-md bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 text-xs font-medium transition-colors"
              >
                Reopen Task
              </button>
              <div className="flex-1" />
              <button
                onClick={handleDelete}
                className="px-3 py-1.5 rounded-md bg-red-900/30 hover:bg-red-800/40 text-red-400 hover:text-red-300 text-xs font-medium transition-colors"
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
