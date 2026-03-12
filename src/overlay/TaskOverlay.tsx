import { useState, useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { startRecording, stopRecording } from '../lib/audio';
import { Waveform } from './Waveform';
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

  const handleCreateTask = () => {
    ipc.setOverlayMode('new-task');
  };

  // No current task — empty state
  if (!currentTaskId || !task) {
    return (
      <div className="flex flex-col items-center justify-center py-8 px-6 text-center gap-4">
        <p className="text-lg font-medium" style={{ color: '#e2e8f0' }}>
          What are you working on?
        </p>
        <p className="text-sm" style={{ color: '#64748b' }}>
          Press <kbd className="px-1.5 py-0.5 rounded text-xs font-mono"
            style={{ background: '#334155', color: '#94a3b8' }}>
            {'\u2318\u21E7\u2325Space'}
          </kbd> to create a task
        </p>
        <button
          onClick={handleCreateTask}
          className="mt-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer"
          style={{
            background: 'rgba(125, 211, 252, 0.15)',
            color: '#7dd3fc',
            border: '1px solid rgba(125, 211, 252, 0.25)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(125, 211, 252, 0.25)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'rgba(125, 211, 252, 0.15)';
          }}
        >
          + Create a Task
        </button>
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
  const displaySteps = expanded
    ? [...completedSteps, ...incompleteSteps]
    : incompleteSteps.slice(0, 3);
  const hasMoreSteps = !expanded && (incompleteSteps.length > 3 || completedSteps.length > 0);
  const showExpanded = expanded && (completedSteps.length > 0 || incompleteSteps.length > 3);

  // Last log entry
  const lastLog = logEntries.length > 0 ? logEntries[logEntries.length - 1] : null;
  const lastLogText = lastLog?.cleaned_text || lastLog?.transcript || null;

  return (
    <div className="flex flex-col gap-0">
      {/* Task header */}
      <div className="px-4 pt-4 pb-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: '#86efac' }} />
          <span className="text-sm font-semibold truncate" style={{ color: '#e2e8f0' }}>
            {task.title}
          </span>
        </div>
        {recordingState === 'idle' && (startTime || elapsed) && (
          <p className="text-xs mt-1 ml-4" style={{ color: '#64748b' }}>
            {startTime}{startTime && elapsed ? ' \u00B7 ' : ''}{elapsed}
          </p>
        )}
      </div>

      {/* Recording state */}
      {recordingState === 'recording' && (
        <div className="px-4 py-3">
          <div className="mb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />
          <Waveform isActive={true} />
          <p className="text-xs text-center mt-2" style={{ color: '#94a3b8' }}>
            Recording... tap to stop
          </p>
          <div className="flex justify-center mt-3">
            <button
              onClick={handleStopRecording}
              className="px-5 py-2 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer flex items-center gap-2"
              style={{
                background: 'rgba(253, 164, 175, 0.15)',
                color: '#fda4af',
                border: '1px solid rgba(253, 164, 175, 0.25)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(253, 164, 175, 0.25)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(253, 164, 175, 0.15)';
              }}
            >
              <span style={{ fontSize: '12px' }}>{'\u23F9'}</span> Stop
            </button>
          </div>
        </div>
      )}

      {/* Transcribing state */}
      {recordingState === 'transcribing' && (
        <div className="px-4 py-6 flex flex-col items-center gap-3">
          <div className="w-5 h-5 rounded-full border-2 border-t-transparent animate-spin"
            style={{ borderColor: '#7dd3fc', borderTopColor: 'transparent' }} />
          <p className="text-sm" style={{ color: '#94a3b8' }}>Transcribing...</p>
        </div>
      )}

      {/* Done state — flash transcript */}
      {recordingState === 'done' && (
        <div className="px-4 py-4">
          <div className="mb-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />
          <p className="text-sm leading-relaxed" style={{ color: '#86efac' }}>
            {doneText}
          </p>
        </div>
      )}

      {/* Default idle state — substeps, last log, mic button */}
      {recordingState === 'idle' && (
        <>
          {/* Substeps */}
          {substeps.length > 0 && (
            <div className="px-4 pb-2">
              <div className="mb-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />
              <div className="flex flex-col gap-1">
                {expanded && completedSteps.map((step) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="text-xs" style={{ color: '#64748b' }}>{'\u2713'}</span>
                    <span className="text-xs line-through" style={{ color: '#475569' }}>
                      {step.text}
                    </span>
                  </div>
                ))}
                {(expanded ? incompleteSteps : incompleteSteps.slice(0, 3)).map((step, idx) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{
                        border: '1.5px solid',
                        borderColor: idx === 0 && !expanded ? '#7dd3fc' : '#64748b',
                      }} />
                    <span className="text-xs"
                      style={{ color: idx === 0 && !expanded ? '#7dd3fc' : '#94a3b8' }}>
                      {step.text}
                    </span>
                  </div>
                ))}
              </div>
              {(hasMoreSteps || showExpanded) && (
                <button
                  onClick={() => setExpanded(!expanded)}
                  className="text-xs mt-1 cursor-pointer bg-transparent border-none"
                  style={{ color: '#64748b' }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = '#94a3b8'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = '#64748b'; }}
                >
                  {expanded ? 'Show less' : `Show all (${completedSteps.length + incompleteSteps.length})`}
                </button>
              )}
            </div>
          )}

          {/* Last log entry */}
          {lastLogText && (
            <div className="px-4 pb-2">
              <div className="mb-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />
              <p className="text-xs" style={{ color: '#64748b' }}>
                <span style={{ color: '#475569' }}>Last:</span>{' '}
                {lastLogText.length > 60 ? lastLogText.slice(0, 60) + '...' : lastLogText}
              </p>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="px-4 pb-2">
              <p className="text-xs" style={{ color: '#fda4af' }}>{error}</p>
            </div>
          )}

          {/* Mic button */}
          <div className="px-4 pt-1 pb-4">
            <div className="mb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />
            <div className="flex justify-center">
              <button
                onClick={handleStartRecording}
                className="px-5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer flex items-center gap-2"
                style={{
                  background: 'rgba(125, 211, 252, 0.15)',
                  color: '#7dd3fc',
                  border: '1px solid rgba(125, 211, 252, 0.25)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(125, 211, 252, 0.25)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(125, 211, 252, 0.15)';
                }}
              >
                <span style={{ fontSize: '14px' }}>{'\uD83C\uDF99'}</span> Log update
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
