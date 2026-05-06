import { useVoiceCommand } from '../hooks/useVoiceCommand';

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceCommandButton() {
  const { phase, transcript, summary, error, duration, toggle, reset } = useVoiceCommand();

  return (
    <div className="fixed bottom-20 right-6 z-40 flex flex-col items-end gap-2">
      {/* Feedback tooltip above the button */}
      {(phase === 'transcribing' || phase === 'analyzing') && (
        <div className="bg-slate-800 border border-white/10 rounded-lg px-3 py-2 text-xs max-w-[240px] shadow-xl animate-in fade-in">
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
              onClick={reset}
              className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded"
              aria-label="Cancel voice command"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {phase === 'done' && summary && (
        <div className="bg-slate-800 border border-accent-green/20 rounded-lg px-3 py-2 text-xs max-w-[280px] shadow-xl animate-in fade-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              {transcript && (
                <div className="mb-1.5">
                  <div className="text-slate-500 text-[10px]">Heard:</div>
                  <div className="text-slate-400 italic break-words text-[11px]">"{transcript}"</div>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-accent-green mb-1">
                <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Done
              </div>
              <div className="text-slate-300 break-words">{summary}</div>
            </div>
            <button
              onClick={reset}
              className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded"
              aria-label="Dismiss"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {phase === 'error' && error && (
        <div className="bg-slate-800 border border-accent-rose/20 rounded-lg px-3 py-2 text-xs max-w-[240px] shadow-xl animate-in fade-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-accent-rose break-words">{error}</div>
            </div>
            <button
              onClick={reset}
              className="flex-shrink-0 p-1 -mr-1 -mt-0.5 text-slate-600 hover:text-slate-300 transition-colors rounded"
              aria-label="Dismiss"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* The button */}
      <button
        onClick={phase === 'transcribing' || phase === 'analyzing' ? reset : () => toggle()}
        aria-label={
          phase === 'recording' ? 'Stop recording'
          : phase === 'transcribing' || phase === 'analyzing' ? 'Cancel voice command'
          : phase === 'done' ? 'Command complete'
          : phase === 'error' ? 'Command failed'
          : 'Start voice command'
        }
        className={`group relative w-14 h-14 rounded-full shadow-lg transition-all duration-200 flex items-center justify-center ${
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
        {/* Pulse ring while recording */}
        {phase === 'recording' && (
          <span className="absolute inset-0 rounded-full bg-accent-rose/30 animate-ping" />
        )}

        {phase === 'recording' ? (
          <div className="flex flex-col items-center relative z-10">
            <span className="w-3 h-3 rounded-sm bg-white" />
            <span className="text-[9px] text-white/80 mt-0.5 font-medium">{formatDuration(duration)}</span>
          </div>
        ) : phase === 'transcribing' || phase === 'analyzing' ? (
          <svg className="w-5 h-5 text-white/60 group-hover:text-white transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : phase === 'done' ? (
          <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        ) : phase === 'error' ? (
          <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
          </svg>
        )}
      </button>
    </div>
  );
}
