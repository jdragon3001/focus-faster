import { useState } from 'react';
import { useVoiceCommand } from '../hooks/useVoiceCommand';

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceCommandButton() {
  const { phase, transcript, summary, error, duration, toggle, cancel, reset } = useVoiceCommand();
  const [isHovered, setIsHovered] = useState(false);

  // This pill is the app-wide status surface: it reports voice activity no
  // matter which control started it — the button here, the new-task mic, or the
  // log-timeline mic. It used to filter on activeSource === 'global', so
  // recording from anywhere else produced no visible feedback at all.
  const isActive = phase !== 'idle';
  const showExpanded = isHovered || isActive;

  return (
    <div
      className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center pb-[max(env(safe-area-inset-bottom),0.5rem)] md:pb-0"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Invisible hover catch area — desktop only */}
      {!isActive && (
        <div className="hidden md:block w-24 h-12" />
      )}

      {/* Listening — confirms the mic is actually live, and doubles as a cancel
          target so you never have to hunt for a way out of a recording. */}
      {phase === 'recording' && (
        <button
          onClick={cancel}
          aria-label="Voice status, click to cancel"
          className="group mb-2 bg-slate-800 border border-accent-rose/25 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-200 text-left"
        >
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2 flex-shrink-0">
              <span className="absolute inline-flex h-full w-full rounded-full bg-accent-rose opacity-75 animate-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-accent-rose" />
            </span>
            <span className="text-slate-300 font-medium">Listening</span>
            <span className="text-slate-500 tabular-nums">{formatDuration(duration)}</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500 group-hover:text-slate-300 transition-colors">
            click to cancel
          </div>
        </button>
      )}

      {/* Transcribing / thinking — shows the transcript the moment it exists. */}
      {(phase === 'transcribing' || phase === 'analyzing') && (
        <button
          onClick={reset}
          aria-label="Voice status, click to cancel"
          className="group mb-2 bg-slate-800 border border-white/10 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-200 text-left"
        >
          {transcript ? (
            <>
              <div className="text-slate-500 text-[10px] mb-1">Heard:</div>
              <div className="text-slate-300 italic break-words">&ldquo;{transcript}&rdquo;</div>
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
          <div className="mt-1 text-[10px] text-slate-600 group-hover:text-slate-300 transition-colors">
            click to cancel
          </div>
        </button>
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
      {phase === 'warning' && summary && (
        <div className="mb-2 bg-slate-800 border border-amber-400/20 rounded-lg px-3 py-2 text-xs max-w-[220px] shadow-xl">
          <div className="flex items-center gap-1.5 text-amber-400 mb-1">
            <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
            Not recognized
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
        onClick={phase === 'transcribing' || phase === 'analyzing' ? reset : () => toggle()}
        aria-label={
          phase === 'recording' ? 'Stop recording'
          : phase === 'transcribing' || phase === 'analyzing' ? 'Cancel voice command'
          : phase === 'done' ? 'Command complete'
          : phase === 'warning' ? 'Command not recognized'
          : phase === 'error' ? 'Command failed'
          : 'Start voice command'
        }
        className={`relative transition-all ease-out flex items-center justify-center overflow-hidden ${
          showExpanded
            ? 'w-11 h-11 rounded-full mb-2 shadow-lg'
            : 'w-11 h-11 rounded-full mb-2 shadow-lg md:w-14 md:h-2 md:rounded-t-full md:mb-0 md:shadow-none'
        } ${
          phase === 'recording'
            ? 'bg-accent-rose/90 hover:bg-accent-rose'
            : phase === 'transcribing' || phase === 'analyzing'
              ? 'bg-slate-700 hover:bg-slate-600'
              : phase === 'done'
                ? 'bg-accent-green/80 hover:bg-accent-green'
                : phase === 'warning'
                  ? 'bg-amber-500/80 hover:bg-amber-500'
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

        <span className={showExpanded ? '' : 'md:hidden'}>
          {phase === 'recording' ? (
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
          ) : phase === 'warning' ? (
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
          ) : phase === 'error' ? (
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          ) : (
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
            </svg>
          )}
        </span>
      </button>
    </div>
  );
}
