import { useState, useEffect, useRef } from 'react';
import type { VoiceCommandPhase } from '../shared/types';

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceCommandPill() {
  const [phase, setPhase] = useState<VoiceCommandPhase>('idle');
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(() => {
    const unsub = window.electronAPI.onVoiceCommandState((state) => {
      const p = state.phase as VoiceCommandPhase;
      setPhase(p);
      setSummary(state.summary ?? null);
      setError(state.error ?? null);

      if (p === 'recording') {
        setDuration(0);
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
      } else {
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = undefined; }
      }
    });
    return unsub;
  }, []);

  if (phase === 'idle') return null;

  return (
    <div className="flex items-center justify-center w-full h-full select-none" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
      <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-slate-900/90 backdrop-blur-sm border border-white/[0.06] shadow-xl max-w-[280px]">
        {phase === 'recording' && (
          <>
            <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
              <span className="absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75 animate-ping" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
            </span>
            <span className="text-[11px] text-slate-300 font-medium">
              Recording {formatDuration(duration)}
            </span>
            <span className="text-[10px] text-slate-500 ml-1">
              press shortcut to stop
            </span>
          </>
        )}

        {(phase === 'transcribing' || phase === 'analyzing') && (
          <>
            <svg className="w-3.5 h-3.5 text-slate-400 animate-spin flex-shrink-0" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span className="text-[11px] text-slate-300">
              {phase === 'transcribing' ? 'Transcribing...' : 'Processing...'}
            </span>
          </>
        )}

        {phase === 'done' && (
          <>
            <svg className="w-3.5 h-3.5 text-green-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            <span className="text-[11px] text-slate-300 truncate">
              {summary || 'Done'}
            </span>
          </>
        )}

        {phase === 'warning' && (
          <>
            <svg className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
            <span className="text-[11px] text-amber-300 truncate">
              {summary || 'Not recognized'}
            </span>
          </>
        )}

        {phase === 'error' && (
          <>
            <svg className="w-3.5 h-3.5 text-red-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
            <span className="text-[11px] text-red-300 truncate">
              {error || 'Error'}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
