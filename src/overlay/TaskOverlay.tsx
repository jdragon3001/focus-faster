import { useState, useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { startRecording, stopRecording } from '../lib/audio';

import type { SubStep, LogEntry, Task } from '../shared/types';

type RecordingState = 'idle' | 'recording' | 'transcribing' | 'done';

export function TaskOverlay() {
  const currentTaskId = useStore((s) => s.currentTaskId);
  const tasks = useStore((s) => s.tasks);
  const activeSession = useStore((s) => s.activeSession);

  const [task, setTask] = useState<Task | null>(null);
  const [substeps, setSubsteps] = useState<SubStep[]>([]);
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [doneText, setDoneText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState('');

  const doneTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Find current task from store
  useEffect(() => {
    if (!currentTaskId) {
      setTask(null);
      setSubsteps([]);
      setLogEntries([]);
      return;
    }
    const found = tasks.find((t) => t.id === currentTaskId) ?? null;
    setTask(found);
  }, [currentTaskId, tasks]);

  // Fetch substeps and log entries when task changes
  useEffect(() => {
    if (!currentTaskId) return;

    ipc.getSubsteps(currentTaskId).then(setSubsteps);
    ipc.getLogEntries(currentTaskId).then(setLogEntries);
  }, [currentTaskId]);

  // Session elapsed time
  useEffect(() => {
    if (!activeSession?.started_at) {
      setElapsed('');
      return;
    }

    const update = () => {
      const start = new Date(activeSession.started_at).getTime();
      const now = Date.now();
      const diffMin = Math.floor((now - start) / 60000);

      if (diffMin < 1) {
        setElapsed('just now');
      } else if (diffMin < 60) {
        setElapsed(`${diffMin} min`);
      } else {
        const h = Math.floor(diffMin / 60);
        const m = diffMin % 60;
        setElapsed(`${h}h ${m}m`);
      }
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [activeSession?.started_at]);

  const handleStartRecording = useCallback(async () => {
    if (!currentTaskId) return;
    setError(null);
    try {
      // Ensure there's an active session
      if (!activeSession) {
        await ipc.startSession(currentTaskId);
      }

      await startRecording();
      setRecordingState('recording');
      await ipc.setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start recording');
    }
  }, [currentTaskId, activeSession]);

  const handleCancelRecording = useCallback(async () => {
    await ipc.setRecording(false);
    try {
      await stopRecording();
    } catch { /* ignore */ }
    setRecordingState('idle');
    ipc.setOverlayMode('hidden');
  }, []);

  const handleStopRecording = useCallback(async () => {
    setError(null);
    await ipc.setRecording(false);
    try {
      const buffer = await stopRecording();
      setRecordingState('transcribing');

      const result = await ipc.submitAudio(buffer);
      const displayText = result.logEntry?.cleaned_text || result.transcript;

      setDoneText(displayText);
      setRecordingState('done');

      // Refresh log entries
      if (currentTaskId) {
        ipc.getLogEntries(currentTaskId).then(setLogEntries);
        ipc.getSubsteps(currentTaskId).then(setSubsteps);
      }

      doneTimerRef.current = setTimeout(() => {
        setRecordingState('idle');
        setDoneText('');
        ipc.setOverlayMode('hidden');
      }, 1500);
    } catch (err) {
      setRecordingState('idle');
      setError(err instanceof Error ? err.message : 'Recording failed');
    }
  }, [currentTaskId]);

  // Cleanup done timer
  useEffect(() => {
    return () => {
      if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
    };
  }, []);

  // Listen for stop-recording event from main process (global shortcut toggle)
  useEffect(() => {
    const unsub = ipc.onStopRecording(() => {
      if (recordingState === 'recording') {
        handleStopRecording();
      }
    });
    return unsub;
  }, [recordingState, handleStopRecording]);

  // Auto-start recording when overlay opens via Option+Space
  useEffect(() => {
    const unsub = ipc.onAutoRecord(() => {
      if (currentTaskId && recordingState === 'idle') {
        setRecordingState('recording');
        handleStartRecording();
      }
    });
    return unsub;
  }, [currentTaskId, recordingState, handleStartRecording]);

  // Listen for data-changed events to refresh substeps and log entries
  useEffect(() => {
    if (!currentTaskId) return;
    const unsub = ipc.onDataChanged((data) => {
      if (data.taskId !== currentTaskId) return;
      if (data.type === 'substeps') {
        ipc.getSubsteps(currentTaskId).then(setSubsteps);
      } else if (data.type === 'log-entries') {
        ipc.getLogEntries(currentTaskId).then(setLogEntries);
      }
    });
    return unsub;
  }, [currentTaskId]);

  // No current task — empty state
  if (!currentTaskId || !task) {
    return (
      <div className="flex flex-col items-center justify-center py-6 px-6 text-center gap-3">
        <p className="text-[13px] font-medium" style={{ color: '#ddd' }}>
          No active task
        </p>
        <button
          onClick={() => ipc.setOverlayMode('new-task')}
          className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer"
          style={{ background: 'rgba(255, 255, 255, 0.06)', color: '#aaa', border: 'none' }}
        >
          Create one
        </button>
        <p className="text-[10px]" style={{ color: '#555' }}>
          or press <kbd className="px-1 py-0.5 rounded text-[10px] font-mono" style={{ background: 'rgba(255,255,255,0.08)', color: '#888' }}>{'\u2325N'}</kbd>
        </p>
      </div>
    );
  }

  // Format start time
  const startTime = activeSession?.started_at
    ? new Date(activeSession.started_at).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).toLowerCase()
    : '';

  // Substep display logic
  const completedSteps = substeps.filter((s) => s.completed);
  const incompleteSteps = substeps.filter((s) => !s.completed);
  const hasMoreSteps = !expanded && (incompleteSteps.length > 3 || completedSteps.length > 0);
  const showExpanded = expanded && (completedSteps.length > 0 || incompleteSteps.length > 3);

  // Last log entry
  const lastLog = logEntries.length > 0 ? logEntries[logEntries.length - 1] : null;
  const lastLogText = lastLog?.cleaned_text || lastLog?.transcript || null;

  return (
    <div className="flex flex-col gap-0">
      {/* Task header */}
      <div className="px-4 pt-3.5 pb-1.5">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#6ee7b7' }} />
          <span className="text-[13px] font-medium" style={{ color: '#f0f0f0' }}>
            {task.title}
          </span>
        </div>
        {(startTime || elapsed) && recordingState === 'idle' && (
          <p className="text-[11px] mt-0.5 ml-3.5" style={{ color: '#666' }}>
            {startTime}{startTime && elapsed ? ' \u00B7 ' : ''}{elapsed}
          </p>
        )}
      </div>

      {/* Recording state */}
      {recordingState === 'recording' && (
        <div className="px-4 py-4">
          <div className="flex items-center justify-center gap-2">
            <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: '#f87171' }} />
            <span className="text-[11px]" style={{ color: '#999' }}>Listening...</span>
          </div>
          <div className="flex justify-center gap-2 mt-3">
            <button
              onClick={handleCancelRecording}
              className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer"
              style={{ background: 'transparent', color: '#666', border: 'none' }}
            >
              Cancel
            </button>
            <button
              onClick={handleStopRecording}
              className="px-4 py-1.5 rounded-lg text-[12px] font-medium transition-opacity hover:opacity-80 cursor-pointer"
              style={{ background: 'rgba(248, 113, 113, 0.08)', color: '#f87171', border: 'none' }}
            >
              Stop
            </button>
          </div>
        </div>
      )}

      {/* Transcribing state */}
      {recordingState === 'transcribing' && (
        <div className="px-4 py-5 flex flex-col items-center gap-2">
          <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin"
            style={{ borderColor: '#888', borderTopColor: 'transparent' }} />
          <p className="text-[11px]" style={{ color: '#888' }}>Processing...</p>
        </div>
      )}

      {/* Done state — flash transcript */}
      {recordingState === 'done' && (
        <div className="px-4 py-3">
          <p className="text-[12px] leading-relaxed" style={{ color: '#6ee7b7' }}>
            {doneText}
          </p>
        </div>
      )}

      {/* Default idle state — substeps, last log, mic button */}
      {recordingState === 'idle' && (
        <>
          {/* Substeps */}
          {substeps.length > 0 && (
            <div className="px-4 pb-1.5">
              <div className="mb-1.5" style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }} />
              <div className="flex flex-col gap-0.5">
                {expanded && completedSteps.map((step) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="text-[10px]" style={{ color: '#555' }}>{'\u2713'}</span>
                    <span className="text-[11px] line-through" style={{ color: '#444' }}>
                      {step.text}
                    </span>
                  </div>
                ))}
                {(expanded ? incompleteSteps : incompleteSteps.slice(0, 3)).map((step, idx) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                      style={{
                        border: '1px solid',
                        borderColor: idx === 0 && !expanded ? '#888' : '#555',
                      }} />
                    <span className="text-[11px]"
                      style={{ color: idx === 0 && !expanded ? '#aaa' : '#666' }}>
                      {step.text}
                    </span>
                  </div>
                ))}
              </div>
              {(hasMoreSteps || showExpanded) && (
                <button
                  onClick={() => setExpanded(!expanded)}
                  className="text-[10px] mt-1 cursor-pointer bg-transparent border-none transition-opacity hover:opacity-80"
                  style={{ color: '#555' }}
                >
                  {expanded ? 'Show less' : `Show all (${completedSteps.length + incompleteSteps.length})`}
                </button>
              )}
            </div>
          )}

          {/* Last log entry */}
          {lastLogText && (
            <div className="px-4 pb-1.5">
              <div className="mb-1.5" style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }} />
              <p className="text-[11px] italic" style={{ color: '#666' }}>
                {lastLogText.length > 80 ? lastLogText.slice(0, 80) + '...' : lastLogText}
              </p>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="px-4 pb-2">
              <p className="text-[11px]" style={{ color: '#f87171' }}>{error}</p>
            </div>
          )}

          {/* Mic button */}
          <div className="px-4 pt-1 pb-3.5">
            <div className="flex justify-center">
              <button
                onClick={handleStartRecording}
                className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer"
                style={{
                  background: 'rgba(255, 255, 255, 0.04)',
                  color: '#666',
                  border: 'none',
                }}
              >
                Click to record
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
