import { useState, useRef, useCallback, useEffect } from 'react';
import { startRecording, stopRecording } from '../lib/audio';
import { ipc } from '../lib/ipc';

type Phase = 'idle' | 'recording' | 'transcribing' | 'analyzing' | 'done' | 'error' | 'confirming';

interface ProposedOp {
  op: string;
  detail: string;
  confidence: number;
  approved: boolean;
}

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
  const [proposedOps, setProposedOps] = useState<ProposedOp[]>([]);
  const [pendingCommandId, setPendingCommandId] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const autoDismissRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const unsub = ipc.onVoiceCommandResult((data) => {
      const d = data as typeof data & { proposed?: Array<{ op: string; detail: string; confidence: number }>; pendingCommandId?: string };
      if (d.proposed && d.proposed.length > 0 && d.pendingCommandId) {
        setProposedOps(d.proposed.map(p => ({ ...p, approved: true })));
        setPendingCommandId(d.pendingCommandId);
        setSummary(d.summary);
        setPhase('confirming');
      } else if (d.hasError) {
        const ambiguous = d.operations.find((op) => op.op === 'ambiguous');
        setError(ambiguous?.detail ?? 'Could not understand the command');
        setPhase('error');
      } else {
        setSummary(d.summary);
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

  const handleCancel = useCallback(() => {
    setPhase('idle');
    setTranscript(null);
    setSummary(null);
    setError(null);
    setProposedOps([]);
    setPendingCommandId(null);
    if (timerRef.current) clearInterval(timerRef.current);
    if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!pendingCommandId) return;
    const approved = proposedOps
      .map((op, i) => op.approved ? i : -1)
      .filter(i => i >= 0);

    if (approved.length === 0) {
      handleCancel();
      return;
    }

    setPhase('analyzing');
    const res = await ipc.confirmVoiceCommand(pendingCommandId, approved);
    if (res.error) {
      setError(res.error);
      setPhase('error');
    } else {
      setSummary(res.summary ?? 'Done.');
      setPhase('done');
    }
    setProposedOps([]);
    setPendingCommandId(null);
  }, [pendingCommandId, proposedOps, handleCancel]);

  const toggleProposedOp = useCallback((index: number) => {
    setProposedOps(prev => prev.map((op, i) => i === index ? { ...op, approved: !op.approved } : op));
  }, []);

  const handleToggle = useCallback(async () => {
    if (phase === 'recording') {
      if (timerRef.current) clearInterval(timerRef.current);
      const result = await stopRecording();

      if (result.buffer.byteLength < 1024) {
        setPhase('idle');
        return;
      }

      setPhase('transcribing');
      await ipc.setRecording(false);

      const res = await ipc.submitVoiceCommand(result.buffer);

      if (res.error) {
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

  return (
    <div className="fixed bottom-16 right-4 z-40 flex flex-col items-end gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
      {(phase === 'transcribing' || phase === 'analyzing') && (
        <div className="bg-slate-800 border border-white/10 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl">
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
            <button
              onClick={handleCancel}
              className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {phase === 'confirming' && proposedOps.length > 0 && (
        <div className="bg-slate-800 border border-accent-amber/20 rounded-lg px-3 py-2.5 text-xs max-w-[280px] shadow-xl">
          <div className="flex items-center justify-between mb-2">
            <span className="text-slate-300 font-medium text-[11px]">Confirm actions</span>
            <button onClick={handleCancel} className="p-0.5 text-slate-600 hover:text-slate-300 transition-colors">
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div className="flex flex-col gap-1.5 mb-2.5">
            {proposedOps.map((op, i) => (
              <label key={i} className="flex items-start gap-2 cursor-pointer group/op">
                <input
                  type="checkbox"
                  checked={op.approved}
                  onChange={() => toggleProposedOp(i)}
                  className="mt-0.5 accent-accent-amber w-3 h-3 flex-shrink-0"
                />
                <span className={`text-[11px] leading-snug ${op.approved ? 'text-slate-300' : 'text-slate-600 line-through'}`}>
                  {op.detail}
                </span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              onClick={handleCancel}
              className="px-2.5 py-1 rounded text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
            >
              Dismiss
            </button>
            <button
              onClick={handleConfirm}
              className="px-2.5 py-1 rounded text-[10px] font-medium bg-accent-amber/15 text-accent-amber hover:bg-accent-amber/25 transition-colors"
            >
              Confirm
            </button>
          </div>
        </div>
      )}
      {phase === 'done' && summary && (
        <div className="bg-slate-800 border border-accent-green/20 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 text-accent-green mb-1">
                <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Done
              </div>
              <div className="text-slate-300 break-words">{summary}</div>
            </div>
            <button
              onClick={handleCancel}
              className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {phase === 'error' && error && (
        <div className="bg-slate-800 border border-accent-rose/20 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-accent-rose break-words">{error}</div>
            </div>
            <button
              onClick={handleCancel}
              className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}

      <button
        onClick={phase === 'transcribing' || phase === 'analyzing' ? handleCancel : handleToggle}
        className={`group relative w-12 h-12 rounded-full shadow-lg transition-all duration-200 flex items-center justify-center ${
          phase === 'recording'
            ? 'bg-accent-rose/90 hover:bg-accent-rose scale-110'
            : phase === 'transcribing' || phase === 'analyzing'
              ? 'bg-slate-700 hover:bg-slate-600 cursor-pointer'
              : phase === 'done'
                ? 'bg-accent-green/80 hover:bg-accent-green'
                : phase === 'error'
                  ? 'bg-accent-rose/50 hover:bg-accent-rose/70'
                  : 'bg-accent-purple/80 hover:bg-accent-purple hover:scale-105'
        }`}
      >
        {phase === 'recording' && (
          <span className="absolute inset-0 rounded-full bg-accent-rose/30 animate-ping" />
        )}

        {phase === 'recording' ? (
          <div className="flex flex-col items-center relative z-10">
            <span className="w-2.5 h-2.5 rounded-sm bg-white" />
            <span className="text-[8px] text-white/80 mt-0.5 font-medium">{formatDuration(duration)}</span>
          </div>
        ) : phase === 'transcribing' || phase === 'analyzing' ? (
          <svg className="w-4 h-4 text-white/60 group-hover:text-white transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : phase === 'done' ? (
          <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        ) : phase === 'error' ? (
          <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
          </svg>
        )}
      </button>
    </div>
  );
}
