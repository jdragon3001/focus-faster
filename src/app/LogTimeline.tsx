import { useState, useEffect, useRef, useCallback } from 'react';
import type { LogEntry } from '../shared/types';
import { ipc } from '../lib/ipc';
import { startRecording, stopRecording, cancelRecording } from '../lib/audio';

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

function formatDateLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatHourLabel(iso: string): string {
  const d = new Date(iso);
  let h = d.getHours();
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}${ampm}`;
}

function getDateKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function getHourKey(iso: string): string {
  const d = new Date(iso);
  return `${getDateKey(iso)}-${d.getHours()}`;
}

interface EntryGroup {
  key: string;
  label: string;
  entries: LogEntry[];
}

function groupEntries(entries: LogEntry[], mode: 'days' | 'hours'): EntryGroup[] {
  const sorted = [...entries].sort((a, b) =>
    new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  const groups = new Map<string, { label: string; entries: LogEntry[] }>();

  for (const entry of sorted) {
    const key = mode === 'hours' ? getHourKey(entry.created_at) : getDateKey(entry.created_at);
    if (!groups.has(key)) {
      const label = mode === 'hours'
        ? `${formatDateLabel(entry.created_at)} · ${formatHourLabel(entry.created_at)}`
        : formatDateLabel(entry.created_at);
      groups.set(key, { label, entries: [] });
    }
    groups.get(key)!.entries.push(entry);
  }

  return [...groups.entries()].map(([key, g]) => ({ key, label: g.label, entries: g.entries }));
}

// ─── Inline Voice Mic ──────────────────────────────────────────────

type MicPhase = 'idle' | 'recording' | 'processing' | 'done' | 'error';

function InlineVoiceMic({ taskId, isEmpty }: { taskId: string; isEmpty: boolean }) {
  const [phase, setPhase] = useState<MicPhase>('idle');
  const [duration, setDuration] = useState(0);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval>>(undefined);
  const isActiveRef = useRef(false);

  useEffect(() => {
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  useEffect(() => {
    if (phase !== 'done' && phase !== 'error') return;
    const t = setTimeout(() => { setPhase('idle'); setSummary(null); setError(null); }, 4000);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    const unsub = ipc.onVoiceCommandResult((data) => {
      if (!isActiveRef.current) return;
      isActiveRef.current = false;
      if (data.hasError) {
        const ambiguous = data.operations.find((op) => op.op === 'ambiguous');
        setError(ambiguous?.detail ?? 'Could not understand');
        setPhase('error');
      } else {
        setSummary(data.summary);
        setPhase('done');
      }
    });
    return unsub;
  }, []);

  // Also transition out of processing if we get a data-changed event
  // (handles cases like complete_task where voice-command-result may not
  // arrive before the task switches away and back)
  useEffect(() => {
    if (phase !== 'processing') return;
    const unsub = ipc.onDataChanged((data) => {
      if (data.type === 'log-entries' && isActiveRef.current) {
        isActiveRef.current = false;
        setPhase('done');
        setSummary('Logged');
      }
    });
    return unsub;
  }, [phase]);

  const handleCancelRecording = () => {
    cancelRecording();
    if (timerRef.current) clearInterval(timerRef.current);
    setPhase('idle'); setSummary(null); setError(null);
  };

  const handleToggle = async () => {
    if (phase === 'recording') {
      if (timerRef.current) clearInterval(timerRef.current);
      setPhase('processing');
      try {
        const result = await stopRecording();
        if (result.buffer.byteLength < 1024) { setPhase('idle'); return; }
        isActiveRef.current = true;
        const res = await ipc.submitVoiceCommand(result.buffer, 'log_update');
        if (res.cancelled) { setPhase('idle'); isActiveRef.current = false; }
        else if (res.error) { setError(res.error); setPhase('error'); isActiveRef.current = false; }
      } catch { setError('Voice command failed.'); setPhase('error'); isActiveRef.current = false; }
    } else if (phase === 'idle') {
      setDuration(0); setSummary(null); setError(null);
      try {
        await startRecording();
        setPhase('recording');
        timerRef.current = setInterval(() => setDuration(d => d + 1), 1000);
      } catch { setError('Microphone access denied.'); setPhase('error'); }
    } else if (phase === 'done' || phase === 'error') {
      setPhase('idle'); setSummary(null); setError(null);
    }
  };

  if (isEmpty) {
    return (
      <div className="px-4 py-8 flex flex-col items-center gap-3 select-none">
        <button
          onClick={handleToggle}
          disabled={phase === 'processing'}
          className={`flex items-center gap-2.5 px-5 py-3 rounded-xl text-sm font-medium transition-all ${
            phase === 'recording'
              ? 'bg-accent-rose/15 text-accent-rose'
              : phase === 'processing'
                ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 cursor-wait'
                : phase === 'done'
                  ? 'bg-accent-green/15 text-accent-green'
                  : phase === 'error'
                    ? 'bg-accent-rose/10 text-accent-rose'
                    : 'bg-accent-blue/10 text-accent-blue hover:bg-accent-blue/20 hover:scale-[1.02]'
          }`}
        >
          {phase === 'recording' ? (
            <>
              <span className="w-2.5 h-2.5 rounded-sm bg-accent-rose animate-pulse" />
              {duration}s — tap to stop
              <span
                role="button"
                onClick={(e) => { e.stopPropagation(); handleCancelRecording(); }}
                className="ml-1 text-accent-rose/50 hover:text-accent-rose text-xs cursor-pointer"
              >
                cancel
              </span>
            </>
          ) : phase === 'processing' ? (
            <>
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Processing...
            </>
          ) : phase === 'done' && summary ? (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              <span className="truncate max-w-[200px]">{summary}</span>
            </>
          ) : phase === 'error' && error ? (
            <span className="truncate max-w-[240px]">{error}</span>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
              </svg>
              Record your first update
            </>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="flex justify-center py-3">
      <button
        onClick={handleToggle}
        disabled={phase === 'processing'}
        className={`group flex items-center gap-1.5 transition-all ${
          phase === 'recording'
            ? 'bg-accent-rose/15 text-accent-rose px-3 py-1.5 rounded-full text-xs font-medium'
            : phase === 'processing'
              ? 'text-slate-400 cursor-wait px-3 py-1.5 rounded-full text-xs'
              : phase === 'done'
                ? 'text-accent-green px-3 py-1.5 rounded-full text-xs font-medium'
                : phase === 'error'
                  ? 'text-accent-rose px-3 py-1.5 rounded-full text-xs'
                  : ''
        }`}
        title="Record a voice update"
      >
        {phase === 'recording' ? (
          <>
            <span className="w-2 h-2 rounded-sm bg-accent-rose animate-pulse" />
            {duration}s — tap to stop
            <span
              role="button"
              onClick={(e) => { e.stopPropagation(); handleCancelRecording(); }}
              className="ml-1 text-accent-rose/50 hover:text-accent-rose text-xs cursor-pointer"
            >
              cancel
            </span>
          </>
        ) : phase === 'processing' ? (
          <>
            <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Processing...
          </>
        ) : phase === 'done' && summary ? (
          <>
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            <span className="truncate max-w-[180px]">{summary}</span>
          </>
        ) : phase === 'error' && error ? (
          <span className="truncate max-w-[200px]">{error}</span>
        ) : (
          <svg
            className="w-5 h-5 text-accent-blue/60 hover:text-accent-blue transition-colors"
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
          </svg>
        )}
      </button>
    </div>
  );
}

// ─── Main LogTimeline ──────────────────────────────────────────────

export function LogTimeline({ taskId }: LogTimelineProps) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [groupMode, setGroupMode] = useState<'days' | 'hours'>('days');
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);

  const fetchData = useCallback(async () => {
    const logData = await ipc.getLogEntries(taskId);
    setEntries(logData);
  }, [taskId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    const unsub = ipc.onDataChanged((data) => {
      if (data.taskId !== taskId && data.taskId !== '') return;
      if (data.type === 'log-entries') fetchData();
    });
    return unsub;
  }, [taskId, fetchData]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') fetchData(); };
    const onFocus = () => fetchData();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchData]);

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
    if (trimmed) await ipc.updateLogEntry(id, { cleaned_text: trimmed });
    setEditingId(null);
    fetchData();
  };

  if (entries.length === 0) {
    return <InlineVoiceMic taskId={taskId} isEmpty />;
  }

  const groups = groupEntries(entries, groupMode);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Group mode toggle */}
      <div className="flex justify-end px-4 pb-1.5 flex-shrink-0" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <div className="flex bg-slate-100 dark:bg-slate-800/50 rounded p-0.5 gap-0.5">
          <button
            onClick={() => setGroupMode('days')}
            className={`px-1.5 py-0.5 rounded text-[9px] transition-colors ${
              groupMode === 'days'
                ? 'bg-white text-slate-700 shadow-sm dark:bg-white/10 dark:text-slate-300'
                : 'text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-500'
            }`}
          >
            Days
          </button>
          <button
            onClick={() => setGroupMode('hours')}
            className={`px-1.5 py-0.5 rounded text-[9px] transition-colors ${
              groupMode === 'hours'
                ? 'bg-white text-slate-700 shadow-sm dark:bg-white/10 dark:text-slate-300'
                : 'text-slate-400 hover:text-slate-600 dark:text-slate-600 dark:hover:text-slate-500'
            }`}
          >
            Hours
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0">
        {groups.map((group) => (
          <div key={group.key} className="mb-2">
            {/* Date/hour label */}
            <div className="flex items-center gap-3 px-4 py-2 select-none">
              <div className="h-px flex-1 bg-slate-200 dark:bg-white/5" />
              <span className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-600 font-medium whitespace-nowrap">
                {group.label}
              </span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-white/5" />
            </div>

            {/* Entries with vertical timeline */}
            <div className="px-4">
              {group.entries.map((entry, idx) => {
                const isExpanded = expandedId === entry.id;
                const hasRaw = Boolean(entry.cleaned_text) && entry.transcript !== entry.cleaned_text;
                const isLast = idx === group.entries.length - 1;

                return (
                  <div
                    key={entry.id}
                    onClick={() => {
                      if (editingId === entry.id) return;
                      handleStartEdit(entry);
                    }}
                    className="group flex items-stretch hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors cursor-pointer rounded-md -mx-1 px-1"
                    style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                  >
                    {/* Timeline column */}
                    <div className="flex flex-col items-center w-5 flex-shrink-0 mr-2.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-accent-blue/40 dark:bg-accent-blue/30 mt-2.5 flex-shrink-0" />
                      {!isLast && (
                        <div className="w-px flex-1 bg-slate-200 dark:bg-white/8 my-0.5" />
                      )}
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0 py-1.5">
                      <div className="flex items-start gap-2">
                        <span className="text-[11px] text-slate-400 dark:text-slate-600 mt-0.5 w-12 flex-shrink-0 tabular-nums">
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
                          <span className="flex-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                            {entry.cleaned_text || entry.transcript}
                          </span>
                        )}

                        {editingId !== entry.id && (
                          <div className="flex items-center gap-1 flex-shrink-0 mt-0.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); handleStartEdit(entry); }}
                              className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-opacity"
                              title="Edit"
                            >
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                              </svg>
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); ipc.deleteLogEntry(entry.id); }}
                              className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-400 transition-opacity"
                              title="Delete"
                            >
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        )}
                      </div>

                      {isExpanded && editingId !== entry.id && hasRaw && (
                        <div className="mt-1.5 ml-14 pl-3 border-l border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400 italic leading-relaxed">
                          <div className="text-[9px] uppercase tracking-wider text-slate-400 dark:text-slate-600 not-italic font-medium mb-0.5">
                            Raw transcript
                          </div>
                          {entry.transcript}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <InlineVoiceMic taskId={taskId} isEmpty={false} />
      </div>
    </div>
  );
}
