import { useState, useRef, useCallback, useEffect } from 'react';
import { startRecording, stopRecording, cancelRecording, validateRecording } from '../lib/audio';
import { ipc } from '../lib/ipc';

type Phase = 'idle' | 'recording' | 'transcribing' | 'analyzing' | 'done' | 'error';

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceCommandButton() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [duration, setDuration] = useState(0);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const autoDismissRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isActiveSourceRef = useRef(false);

  useEffect(() => {
    const unsub = ipc.onVoiceCommandResult((data) => {
      if (!isActiveSourceRef.current) return;
      isActiveSourceRef.current = false;
      if (data.hasError) {
        const ambiguous = data.operations.find((op) => op.op === 'ambiguous');
        setError(ambiguous?.detail ?? 'Could not understand the command');
        setPhase('error');
      } else {
        setSummary(data.summary);
        setPhase('done');
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (phase === 'done' || phase === 'error') {
      autoDismissRef.current = setTimeout(() => {
        setPhase('idle');
        setTranscript(null);
        setSummary(null);
        setError(null);
      }, 4000);
    }
    return () => {
      if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
    };
  }, [phase]);

  const handleCancel = useCallback(async () => {
    if (phase === 'recording') {
      cancelRecording();
      await ipc.setRecording(false);
    }
    setPhase('idle');
    setTranscript(null);
    setSummary(null);
    setError(null);
    isActiveSourceRef.current = false;
    if (timerRef.current) clearInterval(timerRef.current);
    if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
  }, [phase]);

  const handleToggle = useCallback(async () => {
    if (phase === 'recording') {
      if (timerRef.current) clearInterval(timerRef.current);
      const result = await stopRecording();

      const validationError = validateRecording(result);
      if (validationError) {
        setError(validationError);
        setPhase('error');
        await ipc.setRecording(false);
        return;
      }

      setPhase('transcribing');
      await ipc.setRecording(false);

      const res = await ipc.submitVoiceCommand(result.buffer);

      if (res.cancelled) {
        setPhase('idle');
        return;
      } else if (res.error) {
        setError(res.error);
        setPhase('error');
      } else if (res.transcript) {
        setTranscript(res.transcript);
        setPhase('analyzing');
      }
    } else if (phase === 'idle') {
      setDuration(0);
      setTranscript(null);
      setSummary(null);
      setError(null);
      isActiveSourceRef.current = true;
      await startRecording();
      await ipc.setRecording(true);
      setPhase('recording');
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } else if (phase === 'done' || phase === 'error') {
      setPhase('idle');
      setTranscript(null);
      setSummary(null);
      setError(null);
    }
  }, [phase]);

  useEffect(() => {
    const unsub = ipc.onToggleVoiceCommand(() => {
      handleToggle();
    });
    return unsub;
  }, [handleToggle]);

  const isActive = phase !== 'idle';
  const showExpanded = isHovered || isActive;

  return (
    <div
      className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center pb-0"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Invisible hover catch area — extends ~48px above the pill */}
      {!isActive && (
        <div className="w-24 h-12" />
      )}
      {/* Cancel hint during recording */}
      {phase === 'recording' && (
        <button
          onClick={handleCancel}
          className="mb-1.5 px-2.5 py-1 rounded-full bg-slate-800/80 border border-white/10 text-[10px] text-slate-400 hover:text-slate-200 transition-colors animate-in fade-in duration-300"
        >
          cancel
        </button>
      )}
      {/* Popover feedback */}
      {(phase === 'transcribing' || phase === 'analyzing') && (
        <div className="mb-2 bg-slate-800 border border-white/10 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              {transcript ? (
                <>
                  <div className="text-slate-500 text-[10px] mb-1">Heard:</div>
                  <div className="text-slate-300 italic break-words">"{transcript}"</div>
                </>
              ) : (
                <div className="text-slate-300">Transcribing...</div>
              )}
              <div className="flex items-center gap-1.5 mt-1.5 text-slate-500">
                <svg className="w-3 h-3 animate-spin flex-shrink-0" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                {transcript ? 'Thinking...' : 'Transcribing...'}
              </div>
            </div>
            <button onClick={handleCancel} className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {phase === 'done' && summary && (
        <div className="mb-2 bg-slate-800 border border-accent-green/20 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl">
          <div className="flex items-center gap-1.5 text-accent-green mb-1">
            <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            Done
          </div>
          <div className="text-slate-300 break-words">{summary}</div>
        </div>
      )}
      {phase === 'error' && error && (
        <div className="mb-2 bg-slate-800 border border-accent-rose/20 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl">
          <div className="text-accent-rose break-words">{error}</div>
        </div>
      )}

      {/* The fluid button */}
      <button
        onClick={phase === 'transcribing' || phase === 'analyzing' ? handleCancel : handleToggle}
        className={`relative transition-all ease-out flex items-center justify-center ${
          showExpanded
            ? 'w-11 h-11 rounded-full mb-2 shadow-lg'
            : 'w-14 h-2 rounded-t-full mb-0'
        } ${
          phase === 'recording'
            ? 'bg-accent-rose/90 hover:bg-accent-rose'
            : phase === 'transcribing' || phase === 'analyzing'
              ? 'bg-slate-700 hover:bg-slate-600'
              : phase === 'done'
                ? 'bg-accent-green/80 hover:bg-accent-green'
                : phase === 'error'
                  ? 'bg-accent-rose/50 hover:bg-accent-rose/70'
                  : showExpanded
                    ? 'bg-accent-blue/80 hover:bg-accent-blue'
                    : 'bg-accent-blue/30 hover:bg-accent-blue/50'
        }`}
        style={{
          transitionDuration: showExpanded ? '300ms' : '400ms',
          transitionTimingFunction: showExpanded ? 'cubic-bezier(0.34, 1.56, 0.64, 1)' : 'cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        {phase === 'recording' && (
          <span className="absolute inset-0 rounded-full bg-accent-rose/30 animate-ping" />
        )}

        {showExpanded && (
          phase === 'recording' ? (
            <div className="flex flex-col items-center relative z-10">
              <span className="w-2.5 h-2.5 rounded-sm bg-white" />
              <span className="text-[7px] text-white/80 mt-0.5 font-medium">{formatDuration(duration)}</span>
            </div>
          ) : phase === 'transcribing' || phase === 'analyzing' ? (
            <svg className="w-4 h-4 text-white/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          ) : phase === 'done' ? (
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          ) : phase === 'error' ? (
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          ) : (
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
            </svg>
          )
        )}
      </button>
    </div>
  );
}
