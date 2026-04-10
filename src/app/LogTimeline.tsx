import { useState, useEffect, useRef, useCallback } from 'react';
import type { LogEntry, Session } from '../shared/types';
import { ipc } from '../lib/ipc';

interface LogTimelineProps {
  taskId: string;
}

function formatShortTime(iso: string): string {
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
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function LogTimeline({ taskId }: LogTimelineProps) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);

  const fetchData = useCallback(async () => {
    const [logData, sessionData] = await Promise.all([
      ipc.getLogEntries(taskId),
      ipc.getSessions(taskId),
    ]);
    setEntries(logData);
    setSessions(sessionData);
  }, [taskId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Listen for data-changed events to refresh log entries and sessions
  useEffect(() => {
    const unsub = ipc.onDataChanged((data) => {
      if (data.taskId !== taskId) return;
      if (data.type === 'log-entries' || data.type === 'sessions') {
        fetchData();
      }
    });
    return unsub;
  }, [taskId, fetchData]);

  // Re-fetch when window regains visibility (catches events missed while hidden)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchData();
    };
    const onFocus = () => fetchData();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchData]);

  // Scroll to bottom when new entries arrive
  useEffect(() => {
    if (entries.length > prevCountRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    prevCountRef.current = entries.length;
  }, [entries.length]);

  const handleStartEdit = (entry: LogEntry) => {
    setEditingId(entry.id);
    setEditText(entry.cleaned_text || entry.transcript);
  };

  const handleSaveEdit = async (id: string) => {
    const trimmed = editText.trim();
    if (trimmed) {
      await ipc.updateLogEntry(id, { cleaned_text: trimmed });
    }
    setEditingId(null);
    fetchData();
  };

  // Group entries by session_id
  const entriesBySession = new Map<string, LogEntry[]>();
  for (const entry of entries) {
    const list = entriesBySession.get(entry.session_id) || [];
    list.push(entry);
    entriesBySession.set(entry.session_id, list);
  }

  // Sort entries within each session by created_at
  for (const [, list] of entriesBySession) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }

  // Filter out empty sessions (no log entries and no summary), then sort
  const sortedSessions = [...sessions]
    .filter((s) => entriesBySession.has(s.id) || s.summary)
    .sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime());

  if (sortedSessions.length === 0 && entries.length === 0) {
    return (
      <div className="px-4 py-6 text-center text-slate-500 text-sm select-none">
        No log entries yet. Open the overlay to record your first update.
      </div>
    );
  }

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0">
      {sortedSessions.map((session, idx) => {
        const sessionEntries = entriesBySession.get(session.id) || [];
        const dateLabel = formatSessionDate(session.started_at);

        return (
          <div key={session.id}>
            {/* Session divider */}
            <div className="flex items-center gap-3 px-4 py-3 select-none">
              <div className="h-px flex-1 bg-slate-200 dark:bg-white/5" />
              <span className="text-[10px] uppercase tracking-wider text-slate-500 font-medium whitespace-nowrap">
                Session {idx + 1} &middot; {dateLabel}
              </span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-white/5" />
            </div>

            {/* Log entries */}
            <div className="space-y-0.5">
              {sessionEntries.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const hasRaw = Boolean(entry.cleaned_text) && entry.transcript !== entry.cleaned_text;
                const awaitingClean = !entry.cleaned_text;
                return (
                  <div
                    key={entry.id}
                    onClick={() => {
                      if (editingId === entry.id) return;
                      setExpandedId(isExpanded ? null : entry.id);
                    }}
                    className="group px-4 py-1.5 hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                    style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                  >
                    <div className="flex items-start gap-3">
                      <span className="text-[11px] text-slate-500 mt-0.5 w-14 flex-shrink-0 tabular-nums">
                        {formatShortTime(entry.created_at)}
                      </span>

                      {editingId === entry.id ? (
                        <input
                          autoFocus
                          value={editText}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditText(e.target.value)}
                          onBlur={() => handleSaveEdit(entry.id)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') handleSaveEdit(entry.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="flex-1 bg-slate-100 border border-slate-300 rounded px-2 py-0.5 text-sm text-slate-900 outline-none focus:border-slate-400 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100 dark:focus:border-slate-500"
                        />
                      ) : (
                        <span className={`flex-1 text-sm leading-relaxed ${awaitingClean ? 'text-slate-400 italic dark:text-slate-500' : 'text-slate-700 dark:text-slate-300'}`}>
                          {entry.cleaned_text || entry.transcript}
                          {awaitingClean && <span className="ml-2 text-[10px] text-slate-400">transcribing…</span>}
                        </span>
                      )}

                      {editingId !== entry.id && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleStartEdit(entry); }}
                          className="opacity-0 group-hover:opacity-100 text-slate-600 hover:text-slate-400 transition-opacity flex-shrink-0 mt-0.5"
                          title="Edit"
                        >
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                          </svg>
                        </button>
                      )}
                    </div>

                    {isExpanded && editingId !== entry.id && hasRaw && (
                      <div className="mt-1.5 ml-[4.25rem] pl-3 border-l border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400 italic leading-relaxed">
                        <div className="text-[9px] uppercase tracking-wider text-slate-400 dark:text-slate-600 not-italic font-medium mb-0.5">
                          Raw transcript
                        </div>
                        {entry.transcript}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

          </div>
        );
      })}
    </div>
  );
}
