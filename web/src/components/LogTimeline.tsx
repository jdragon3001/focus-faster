import { useState, useEffect, useRef, useCallback } from 'react';
import { useTaskDetailStore } from '../stores/task-detail';
import { api } from '../lib/api';
import type { Session, LogEntry } from '../types';
import { useTasksStore } from '../stores/tasks';

function formatTime(iso: string): string {
  const d = new Date(iso);
  let h = d.getHours();
  const m = d.getMinutes();
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${m.toString().padStart(2, '0')}${ampm}`;
}

function formatSessionDate(iso: string): string {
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

function SessionDivider({ session, index }: { session: Session; index: number }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="h-px flex-1 bg-slate-200 dark:bg-white/5" />
      <span className="text-[10px] uppercase tracking-wider text-slate-500 font-medium whitespace-nowrap">
        Session {index + 1} &middot; {formatSessionDate(session.started_at)}
      </span>
      <div className="h-px flex-1 bg-slate-200 dark:bg-white/5" />
    </div>
  );
}

function LogEntryRow({ entry }: { entry: LogEntry }) {
  const deleteLogEntry = useTaskDetailStore((s) => s.deleteLogEntry);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');

  const text = entry.cleaned_text || entry.transcript;
  const hasRaw = Boolean(entry.cleaned_text) && entry.transcript !== entry.cleaned_text;
  const awaitingClean = !entry.cleaned_text;

  const handleStartEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded(true);
    setEditing(true);
    setEditText(text);
  };

  const handleSaveEdit = async () => {
    const trimmed = editText.trim();
    if (trimmed && trimmed !== text) {
      await api.patch(`/logs/${entry.id}`, { cleaned_text: trimmed });
      useTaskDetailStore.getState().handleLogEntryUpdated({
        taskId: entry.task_id,
        entry: { ...entry, cleaned_text: trimmed },
      });
    }
    setEditing(false);
  };

  const toggle = () => {
    if (editing) return;
    setExpanded((v) => !v);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      }}
      className="group/log px-4 py-1.5 hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors cursor-pointer outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-white/[0.04]"
    >
      <div className="flex items-start gap-3">
        <span className="text-[11px] text-text-muted tabular-nums flex-shrink-0 mt-0.5 w-14">
          {formatTime(entry.created_at)}
        </span>

        {editing ? (
          <input
            autoFocus
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onBlur={handleSaveEdit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') handleSaveEdit();
              if (e.key === 'Escape') setEditing(false);
            }}
            className="flex-1 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 rounded-md px-2 py-0.5 text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600"
          />
        ) : (
          <p className={`flex-1 text-sm leading-relaxed ${awaitingClean ? 'text-slate-400 italic dark:text-slate-500' : 'text-slate-700 dark:text-slate-300'}`}>
            {text}
            {awaitingClean && <span className="ml-2 text-[10px] text-slate-400">transcribing…</span>}
          </p>
        )}

        {!editing && (
          <div className="flex gap-1 opacity-0 group-hover/log:opacity-100 focus-within:opacity-100 transition-opacity flex-shrink-0">
            <button
              onClick={handleStartEdit}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
              aria-label="Edit log entry"
              title="Edit"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); deleteLogEntry(entry.id); }}
              className="text-slate-400 hover:text-red-400 transition-colors"
              aria-label="Delete log entry"
              title="Delete"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {expanded && !editing && hasRaw && (
        <div className="mt-1.5 ml-[4.25rem] pl-3 border-l border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400 italic leading-relaxed">
          <div className="text-[9px] uppercase tracking-wider text-slate-400 dark:text-slate-600 not-italic font-medium mb-0.5">
            Raw transcript
          </div>
          {entry.transcript}
        </div>
      )}
    </div>
  );
}

export function LogTimeline() {
  const { sessions, logEntries, fetchTaskDetail } = useTaskDetailStore();
  const currentTaskId = useTasksStore((s) => s.currentTaskId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);

  // Auto-scroll to bottom when new entries arrive
  useEffect(() => {
    if (logEntries.length > prevCountRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    prevCountRef.current = logEntries.length;
  }, [logEntries.length]);

  // Poll for updates while any entry is still awaiting Claude analysis.
  // SSE should deliver `transcript-analyzed` in real time, but if the
  // connection is broken/buffered this ensures the UI never stays stuck
  // on "transcribing…" indefinitely.
  const hasPending = logEntries.some((e) => !e.cleaned_text);
  useEffect(() => {
    if (!hasPending || !currentTaskId) return;
    const interval = setInterval(() => {
      fetchTaskDetail(currentTaskId);
    }, 3000);
    return () => clearInterval(interval);
  }, [hasPending, currentTaskId, fetchTaskDetail]);

  if (sessions.length === 0 && logEntries.length === 0) {
    return (
      <div className="px-4 pt-4 text-text-muted text-xs">
        No log entries yet. Type below or tap the mic to begin.
      </div>
    );
  }

  // Group entries by session
  const entriesBySession = new Map<string, LogEntry[]>();
  for (const entry of logEntries) {
    const list = entriesBySession.get(entry.session_id) ?? [];
    list.push(entry);
    entriesBySession.set(entry.session_id, list);
  }
  for (const [, list] of entriesBySession) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  // Filter out empty sessions (no log entries and no summary)
  const sortedSessions = [...sessions]
    .filter((s) => entriesBySession.has(s.id) || s.summary)
    .sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime());

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0">
      {sortedSessions.map((session, idx) => {
        const sessionEntries = entriesBySession.get(session.id) ?? [];
        return (
          <div key={session.id}>
            <SessionDivider session={session} index={idx} />
            {sessionEntries.map((entry) => (
              <LogEntryRow key={entry.id} entry={entry} />
            ))}
          </div>
        );
      })}
    </div>
  );
}
