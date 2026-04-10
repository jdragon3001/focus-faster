import { useState } from 'react';
import { useTaskDetailStore } from '../stores/task-detail';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import type { LogEntry } from '../types';

interface LogComposerProps {
  taskId: string;
}

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Voice-first log composer.
 *
 * The primary affordance is a large mic button. The mic IS the recording
 * indicator — it pulses and shows the duration while recording. Typing is
 * available behind a subtle "Type instead" toggle for when voice isn't
 * practical.
 */
export function LogComposer({ taskId }: LogComposerProps) {
  const addLogEntry = useTaskDetailStore((s) => s.addLogEntry);
  const ensureSession = useTaskDetailStore((s) => s.ensureSession);
  const handleLogEntryCreated = useTaskDetailStore((s) => s.handleLogEntryCreated);
  const addToast = useToastStore((s) => s.addToast);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [typeMode, setTypeMode] = useState(false);
  const { isRecording, duration, error, startRecording, stopRecording } = useAudioRecorder();

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    const entry = await addLogEntry(taskId, trimmed);
    setSending(false);
    if (entry) {
      setText('');
      setTypeMode(false);
    } else {
      addToast('Failed to add log entry', 'error');
    }
  };

  const handleMic = async () => {
    if (transcribing) return;
    if (isRecording) {
      const blob = await stopRecording();
      if (blob.size === 0) {
        addToast('No audio captured', 'error');
        return;
      }
      const session = await ensureSession(taskId);
      if (!session) {
        addToast('Could not start session', 'error');
        return;
      }
      setTranscribing(true);
      const formData = new FormData();
      formData.append('audio', blob, `recording.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
      formData.append('taskId', taskId);
      formData.append('sessionId', session.id);
      const res = await api.upload<{ transcript: string; logEntry: LogEntry }>('/audio/transcribe', formData);
      setTranscribing(false);
      if (!res.success) {
        addToast(res.error ?? 'Transcription failed', 'error');
      } else if (res.data?.logEntry) {
        // Optimistically insert the log entry into the store immediately from
        // the API response. The SSE `log-entry-created` event may arrive later
        // (or not at all if the proxy is buffering), but handleLogEntryCreated
        // is idempotent — a duplicate SSE event for the same entry will just
        // overwrite with the same data.
        handleLogEntryCreated({ taskId, entry: res.data.logEntry });
      }
    } else {
      startRecording();
    }
  };

  const micLabel = isRecording
    ? `Recording ${formatDuration(duration)} — tap to stop`
    : transcribing
      ? 'Transcribing…'
      : 'Tap to talk';

  return (
    <div className="flex flex-col items-center gap-2 py-1 w-full">
      {/* Primary mic affordance */}
      <button
        type="button"
        onClick={handleMic}
        disabled={transcribing}
        aria-label={isRecording ? 'Stop recording' : 'Start voice log'}
        aria-pressed={isRecording}
        className={`relative flex items-center justify-center w-[72px] h-[72px] rounded-full transition-all outline-none focus-visible:ring-2 focus-visible:ring-accent-purple/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900 ${
          isRecording
            ? 'bg-accent-rose/20 text-accent-rose'
            : transcribing
              ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-wait'
              : 'bg-accent-purple/15 hover:bg-accent-purple/25 text-accent-purple active:scale-95 shadow-sm'
        }`}
      >
        {isRecording ? (
          <>
            <span className="absolute inset-0 rounded-full bg-accent-rose/10 animate-ping" aria-hidden />
            <svg className="w-7 h-7 relative" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
              <rect x="7" y="7" width="10" height="10" rx="2" />
            </svg>
          </>
        ) : transcribing ? (
          <svg className="w-7 h-7 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden>
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
            <path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
        ) : (
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8M12 1a3 3 0 00-3 3v7a3 3 0 006 0V4a3 3 0 00-3-3z" />
          </svg>
        )}
      </button>

      <div className="text-xs text-slate-500 tabular-nums min-h-4" aria-live="polite">
        {micLabel}
      </div>

      {/* Type-instead toggle + inline input */}
      {typeMode ? (
        <div className="w-full flex items-center gap-2 mt-1">
          <input
            autoFocus
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSend(); if (e.key === 'Escape') { setTypeMode(false); setText(''); } }}
            placeholder="Type a log entry…"
            disabled={sending}
            className="flex-1 min-w-0 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-lg px-3 py-2 text-sm outline-none focus:border-accent-purple/50 transition-colors disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={sending || !text.trim()}
            className="px-3 py-2 rounded-lg bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 text-sm font-medium transition-colors disabled:opacity-40 flex-shrink-0"
            aria-label="Send log entry"
          >
            {sending ? '…' : 'Send'}
          </button>
          <button
            onClick={() => { setTypeMode(false); setText(''); }}
            className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 flex-shrink-0"
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setTypeMode(true)}
          className="text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
        >
          or type instead
        </button>
      )}

      {error && <div className="text-accent-rose text-[10px]">{error}</div>}
    </div>
  );
}
