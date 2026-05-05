import { useState, useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { startRecording, stopRecording, validateRecording } from '../lib/audio';

import type { SubStep, LogEntry, Task } from '../shared/types';

type ViewState = 'idle' | 'recording' | 'transcribing' | 'done' | 'quick-recording' | 'quick-processing' | 'quick-done' | 'quick-confirming';

interface QuickProposedOp {
  op: string;
  detail: string;
  confidence: number;
  approved: boolean;
}

export function TaskOverlay() {
  const currentTaskId = useStore((s) => s.currentTaskId);
  const tasks = useStore((s) => s.tasks);
  const activeSession = useStore((s) => s.activeSession);

  const [task, setTask] = useState<Task | null>(null);
  const [substeps, setSubsteps] = useState<SubStep[]>([]);
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [viewState, setViewState] = useState<ViewState>('idle');
  const [doneText, setDoneText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [quickResult, setQuickResult] = useState<{ summary: string; operations: Array<{ op: string; detail: string }> } | null>(null);
  const [quickProposedOps, setQuickProposedOps] = useState<QuickProposedOp[]>([]);
  const [quickPendingCommandId, setQuickPendingCommandId] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);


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
      if (!activeSession) {
        await ipc.startSession(currentTaskId);
      }
      await startRecording();
      setViewState('recording');
      await ipc.setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start recording');
    }
  }, [currentTaskId, activeSession]);

  const handleCancelRecording = useCallback(async () => {
    await ipc.setRecording(false);
    try { await stopRecording(); } catch { /* ignore */ }
    setViewState('idle');
    ipc.setOverlayMode('hidden');
  }, []);

  const handleStopRecording = useCallback(async () => {
    setError(null);
    setSuggestions([]);
    await ipc.setRecording(false);
    try {
      const recording = await stopRecording();

      // Validate recording quality before sending to Whisper
      const validationError = validateRecording(recording);
      if (validationError) {
        setViewState('idle');
        setError(validationError);
        return;
      }

      setViewState('transcribing');

      const result = await ipc.submitAudio(recording.buffer);

      if (result.error) {
        setViewState('idle');
        setError(result.error);
        return;
      }

      const displayText = result.logEntry?.cleaned_text || result.transcript || '';

      setDoneText(displayText);
      setViewState('done');
      setIsAnalyzing(true); // Claude is processing in the background

      if (currentTaskId) {
        ipc.getLogEntries(currentTaskId).then(setLogEntries);
      }
    } catch (err) {
      setViewState('idle');
      setError(err instanceof Error ? err.message : 'Recording failed');
    }
  }, [currentTaskId]);

  const handleStartQuickRecording = useCallback(async () => {
    setError(null);
    try {
      await startRecording();
      setViewState('quick-recording');
      await ipc.setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start recording');
    }
  }, []);

  const handleStopQuickRecording = useCallback(async () => {
    setError(null);
    await ipc.setRecording(false);
    try {
      const recording = await stopRecording();
      const validationError = validateRecording(recording);
      if (validationError) {
        setViewState('idle');
        setError(validationError);
        return;
      }

      setViewState('quick-processing');

      const result = await ipc.submitVoiceCommand(recording.buffer);

      if (result.error) {
        setViewState('idle');
        setError(result.error);
        return;
      }

      const cmdResult = result.result as { summary: string; operations: Array<{ op: string; detail: string }>; proposed?: Array<{ op: string; detail: string; confidence: number }>; pendingCommandId?: string } | undefined;

      if (cmdResult?.proposed && cmdResult.proposed.length > 0 && cmdResult.pendingCommandId) {
        setQuickProposedOps(cmdResult.proposed.map(p => ({ ...p, approved: true })));
        setQuickPendingCommandId(cmdResult.pendingCommandId);
        setQuickResult(cmdResult);
        setViewState('quick-confirming');
      } else {
        setQuickResult(cmdResult ?? null);
        setViewState('quick-done');
      }
    } catch (err) {
      setViewState('idle');
      setError(err instanceof Error ? err.message : 'Recording failed');
    }
  }, []);

  const handleCancelQuickRecording = useCallback(async () => {
    await ipc.setRecording(false);
    try { await stopRecording(); } catch { /* ignore */ }
    setViewState('idle');
    ipc.setOverlayMode('hidden');
  }, []);

  // Listen for stop-recording from main process
  useEffect(() => {
    const unsub = ipc.onStopRecording(() => {
      if (viewState === 'recording') handleStopRecording();
      if (viewState === 'quick-recording') handleStopQuickRecording();
    });
    return unsub;
  }, [viewState, handleStopRecording, handleStopQuickRecording]);

  // Auto-start recording when overlay opens
  useEffect(() => {
    const unsub = ipc.onAutoRecord(() => {
      if (viewState === 'idle') {
        if (currentTaskId) {
          setViewState('recording');
          handleStartRecording();
        } else {
          handleStartQuickRecording();
        }
      }
    });
    return unsub;
  }, [currentTaskId, viewState, handleStartRecording, handleStartQuickRecording]);

  const handleDismiss = useCallback(() => {
    setViewState('idle');
    setDoneText('');
    setSuggestions([]);
    setIsAnalyzing(false);
    ipc.setOverlayMode('hidden');
  }, []);

  const handleQuickConfirm = useCallback(async () => {
    if (!quickPendingCommandId) return;
    const approved = quickProposedOps
      .map((op, i) => op.approved ? i : -1)
      .filter(i => i >= 0);

    if (approved.length === 0) {
      handleDismiss();
      return;
    }

    setViewState('quick-processing');
    const res = await ipc.confirmVoiceCommand(quickPendingCommandId, approved);
    if (res.error) {
      setError(res.error);
      setViewState('idle');
    } else {
      setQuickResult({ summary: res.summary ?? 'Done.', operations: res.operations ?? [] });
      setViewState('quick-done');
    }
    setQuickProposedOps([]);
    setQuickPendingCommandId(null);
  }, [quickPendingCommandId, quickProposedOps, handleDismiss]);

  // Auto-dismiss the done state after analysis finishes + configured duration.
  // If analysis never finishes (Claude fails), fallback after 15s.
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const clearDismissTimers = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = undefined;
    }
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = undefined;
    }
  }, []);

  const startDismissTimer = useCallback(() => {
    clearDismissTimers();
    ipc.getSettings().then((s) => {
      const ms = (s.newTaskDismiss ?? 5) * 1000;
      dismissTimerRef.current = setTimeout(() => {
        dismissTimerRef.current = undefined;
        setViewState('idle');
        setDoneText('');
        setSuggestions([]);
        setIsAnalyzing(false);
        ipc.setOverlayMode('hidden');
      }, ms);
    });
  }, [clearDismissTimers]);

  // When entering done state, set a fallback timer in case analysis never completes
  useEffect(() => {
    if (viewState !== 'done') {
      clearDismissTimers();
      return;
    }
    // Fallback: if analysis hasn't finished in 15s, start dismiss timer anyway
    fallbackTimerRef.current = setTimeout(() => {
      fallbackTimerRef.current = undefined;
      setIsAnalyzing(false);
      startDismissTimer();
    }, 15000);
    return () => clearDismissTimers();
  }, [viewState, clearDismissTimers, startDismissTimer]);

  // When analysis finishes, start the dismiss timer
  useEffect(() => {
    if (viewState === 'done' && !isAnalyzing) {
      startDismissTimer();
    }
  }, [viewState, isAnalyzing, startDismissTimer]);

  // Auto-dismiss quick-done after a short delay
  useEffect(() => {
    if (viewState !== 'quick-done') return;
    const timer = setTimeout(() => {
      setViewState('idle');
      setQuickResult(null);
      ipc.setOverlayMode('hidden');
    }, 3000);
    return () => clearTimeout(timer);
  }, [viewState]);

  const handleAcceptSuggestion = useCallback(async (text: string) => {
    if (!currentTaskId) return;
    await ipc.createSubstep(currentTaskId, text);
    setSuggestions((prev) => prev.filter((s) => s !== text));
  }, [currentTaskId]);

  const handleTitleClick = useCallback(() => {
    if (!task) return;
    setEditTitle(task.title);
    setIsEditingTitle(true);
    setTimeout(() => titleInputRef.current?.focus(), 0);
  }, [task]);

  const handleTitleSave = useCallback(async () => {
    if (!task || !editTitle.trim()) {
      setIsEditingTitle(false);
      return;
    }
    const trimmed = editTitle.trim();
    if (trimmed !== task.title) {
      await ipc.updateTask(task.id, { title: trimmed });
    }
    setIsEditingTitle(false);
  }, [task, editTitle]);

  // Listen for data-changed events — update done text when Claude cleans it
  useEffect(() => {
    if (!currentTaskId) return;
    const unsub = ipc.onDataChanged((data) => {
      if (data.taskId !== currentTaskId) return;
      if (data.type === 'substeps') {
        ipc.getSubsteps(currentTaskId).then(setSubsteps);
      }
      if (data.type === 'log-entries') {
        ipc.getLogEntries(currentTaskId).then((entries) => {
          setLogEntries(entries);
          // If we're in the done state and Claude just cleaned the text, update it
          if (isAnalyzing && entries.length > 0) {
            const latest = entries[entries.length - 1];
            if (latest.cleaned_text) {
              setDoneText(latest.cleaned_text);
              setIsAnalyzing(false);
            }
          }
        });
      }
    });
    return unsub;
  }, [currentTaskId, isAnalyzing]);

  // Listen for substep suggestions in the overlay
  useEffect(() => {
    if (!currentTaskId) return;
    const unsub = ipc.onSubstepSuggestions((data) => {
      if (data.taskId && data.taskId !== currentTaskId) return;
      setSuggestions(data.suggestions);
      setIsAnalyzing(false);
    });
    return unsub;
  }, [currentTaskId]);

  // ─── No task: empty state ──────────────────────────────────────────
  if (!currentTaskId || !task) {
    return (
      <div className="flex flex-col">
        {viewState === 'quick-recording' && (
          <div className="py-2">
            <p className="text-[13px] font-medium text-slate-700 dark:text-[#ddd] mb-3">
              What did you just do?
            </p>
            <div className="flex items-center justify-center gap-2 py-2">
              <span className="w-2 h-2 rounded-full animate-pulse bg-red-400" />
              <span className="text-[11px] text-slate-400 dark:text-[#999]">Listening...</span>
            </div>
            <div className="flex justify-center gap-2 mt-1">
              <button
                onClick={handleCancelQuickRecording}
                className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666]"
                style={{ background: 'transparent', border: 'none' }}
              >
                Cancel
              </button>
              <button
                onClick={handleStopQuickRecording}
                className="px-4 py-1.5 rounded-lg text-[12px] font-medium transition-opacity hover:opacity-80 cursor-pointer text-red-400"
                style={{ background: 'rgba(248, 113, 113, 0.08)', border: 'none' }}
              >
                Done
              </button>
            </div>
          </div>
        )}

        {viewState === 'quick-processing' && (
          <div className="flex flex-col items-center gap-2 py-3">
            <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin border-slate-400 dark:border-[#888]" />
            <p className="text-[11px] text-slate-400 dark:text-[#888]">Processing...</p>
          </div>
        )}

        {viewState === 'quick-confirming' && quickProposedOps.length > 0 && (
          <div className="py-1">
            <p className="text-[12px] font-medium text-slate-700 dark:text-[#ddd] mb-2">
              Confirm actions
            </p>
            <div className="flex flex-col gap-1.5 mb-2.5">
              {quickProposedOps.slice(0, 4).map((op, i) => (
                <label key={i} className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={op.approved}
                    onChange={() => setQuickProposedOps(prev => prev.map((p, j) => j === i ? { ...p, approved: !p.approved } : p))}
                    className="mt-0.5 w-3 h-3 flex-shrink-0 accent-amber-400"
                  />
                  <span className={`text-[11px] leading-snug ${op.approved ? 'text-slate-600 dark:text-[#aaa]' : 'text-slate-400 dark:text-[#555] line-through'}`}>
                    {op.detail}
                  </span>
                </label>
              ))}
              {quickProposedOps.length > 4 && (
                <span className="text-[10px] ml-5 text-slate-400 dark:text-[#555]">
                  +{quickProposedOps.length - 4} more
                </span>
              )}
            </div>
            <div className="flex justify-center gap-2">
              <button
                onClick={handleDismiss}
                className="px-4 py-1.5 rounded-lg text-[11px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666]"
                style={{ background: 'transparent', border: 'none' }}
              >
                Dismiss
              </button>
              <button
                onClick={handleQuickConfirm}
                className="px-4 py-1.5 rounded-lg text-[11px] font-medium transition-opacity hover:opacity-80 cursor-pointer text-amber-400"
                style={{ background: 'rgba(251, 191, 36, 0.08)', border: 'none' }}
              >
                Confirm
              </button>
            </div>
          </div>
        )}

        {viewState === 'quick-done' && quickResult && (
          <div className="py-1">
            <p className="text-[12px] leading-relaxed text-emerald-500 dark:text-[#6ee7b7]">
              {quickResult.summary}
            </p>
            {quickResult.operations.length > 0 && (
              <div className="mt-2 flex flex-col gap-0.5">
                {quickResult.operations.map((op, i) => (
                  <p key={i} className="text-[11px] text-slate-400 dark:text-[#666]">
                    {op.detail}
                  </p>
                ))}
              </div>
            )}
            <div className="flex justify-center mt-3">
              <button
                onClick={handleDismiss}
                className="px-4 py-1 rounded-lg text-[11px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666] bg-black/[0.04] dark:bg-white/[0.04]"
                style={{ border: 'none' }}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {viewState === 'idle' && (
          <div className="flex flex-col items-center justify-center py-4 px-4 text-center gap-3">
            {error && (
              <p className="text-[11px] text-red-400">{error}</p>
            )}
            <p className="text-[13px] font-medium text-slate-700 dark:text-[#ddd]">
              Quick log
            </p>
            <button
              onClick={handleStartQuickRecording}
              className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666] bg-black/[0.04] dark:bg-white/[0.04]"
              style={{ border: 'none' }}
            >
              Click to record
            </button>
            <button
              onClick={() => ipc.setOverlayMode('new-task')}
              className="text-[10px] text-slate-400 dark:text-[#555] hover:opacity-80 transition-opacity cursor-pointer"
              style={{ background: 'none', border: 'none' }}
            >
              or create a new task
            </button>
          </div>
        )}
      </div>
    );
  }

  // ─── Single card ───────────────────────────────────────────────────

  const startTime = activeSession?.started_at
    ? new Date(activeSession.started_at).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).toLowerCase()
    : '';

  const completedSteps = substeps.filter((s) => s.completed);
  const incompleteSteps = substeps.filter((s) => !s.completed);
  const hasMoreSteps = !expanded && (incompleteSteps.length > 3 || completedSteps.length > 0);
  const showExpanded = expanded && (completedSteps.length > 0 || incompleteSteps.length > 3);

  const lastLog = logEntries.length > 0 ? logEntries[logEntries.length - 1] : null;
  const lastLogText = lastLog?.cleaned_text || lastLog?.transcript || null;

  return (
    <div className="flex flex-col">
      {/* ─── Task header (always visible) ─── */}
      <div className="pb-2">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: '#6ee7b7' }} />
          {isEditingTitle ? (
            <input
              ref={titleInputRef}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={handleTitleSave}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleTitleSave();
                if (e.key === 'Escape') setIsEditingTitle(false);
              }}
              className="text-[13px] font-medium bg-transparent outline-none w-full text-slate-800 dark:text-[#f0f0f0]"
              style={{ borderBottom: '1px solid rgba(128,128,128,0.25)', paddingBottom: '1px' }}
            />
          ) : (
            <span
              onClick={handleTitleClick}
              className="text-[13px] font-medium cursor-text hover:opacity-80 transition-opacity flex-1 text-slate-800 dark:text-[#f0f0f0]"
            >
              {task.title}
            </span>
          )}
          <button
            onClick={() => { ipc.showMainWindow(); ipc.setOverlayMode('hidden'); }}
            className="flex-shrink-0 text-[10px] opacity-40 hover:opacity-80 transition-opacity cursor-pointer text-slate-500 dark:text-[#999]"
            style={{ background: 'none', border: 'none' }}
            title="Open log window"
          >
            Open Log
          </button>
        </div>
        {viewState === 'idle' && (startTime || elapsed) && (
          <p className="text-[11px] mt-0.5 ml-3.5 text-slate-400 dark:text-[#666]">
            {startTime}{startTime && elapsed ? ' \u00B7 ' : ''}{elapsed}
          </p>
        )}
      </div>

      {/* ─── Body: swaps based on state ─── */}

      {viewState === 'recording' && (
        <div className="pb-1">
          {/* Show substeps while recording */}
          {substeps.length > 0 && (
            <div className="pb-2">
              <div className="mb-1.5 border-t border-black/[0.04] dark:border-white/[0.04]" />
              <div className="flex flex-col gap-0.5">
                {incompleteSteps.slice(0, 4).map((step, idx) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                      style={{
                        border: '1px solid',
                        borderColor: idx === 0 ? '#888' : '#999',
                      }} />
                    <span className={`text-[11px] ${idx === 0 ? 'text-slate-600 dark:text-[#aaa]' : 'text-slate-400 dark:text-[#666]'}`}>
                      {step.text}
                    </span>
                  </div>
                ))}
                {incompleteSteps.length > 4 && (
                  <span className="text-[10px] ml-3.5 text-slate-400 dark:text-[#555]">
                    +{incompleteSteps.length - 4} more
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-center gap-2 py-2">
            <span className="w-2 h-2 rounded-full animate-pulse bg-red-400" />
            <span className="text-[11px] text-slate-400 dark:text-[#999]">Listening...</span>
          </div>
          <div className="flex justify-center gap-2 mt-1">
            <button
              onClick={handleCancelRecording}
              className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666]"
              style={{ background: 'transparent', border: 'none' }}
            >
              Cancel
            </button>
            <button
              onClick={handleStopRecording}
              className="px-4 py-1.5 rounded-lg text-[12px] font-medium transition-opacity hover:opacity-80 cursor-pointer text-red-400"
              style={{ background: 'rgba(248, 113, 113, 0.08)', border: 'none' }}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {viewState === 'transcribing' && (
        <div className="flex flex-col items-center gap-2 py-3">
          <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin border-slate-400 dark:border-[#888]" />
          <p className="text-[11px] text-slate-400 dark:text-[#888]">Processing...</p>
        </div>
      )}

      {viewState === 'done' && (
        <div className="py-1">
          {/* Logged text */}
          <p className="text-[12px] leading-relaxed text-emerald-500 dark:text-[#6ee7b7]">
            {doneText}
          </p>

          {/* Analyzing indicator */}
          {isAnalyzing && (
            <div className="flex items-center gap-1.5 mt-2">
              <div className="w-3 h-3 rounded-full border border-t-transparent animate-spin border-slate-400 dark:border-[#666]" />
              <span className="text-[10px] text-slate-400 dark:text-[#666]">Analyzing...</span>
            </div>
          )}

          {/* Substep suggestions */}
          {suggestions.length > 0 && (
            <div className="mt-2 pt-2 border-t border-black/[0.04] dark:border-white/[0.04]">
              <p className="text-[10px] mb-1.5 text-slate-400 dark:text-[#666]">Suggested next steps</p>
              <div className="flex flex-col gap-1">
                {suggestions.map((s, i) => (
                  <div key={i} className="flex items-center gap-2 group">
                    <span className="w-1 h-1 rounded-full flex-shrink-0 bg-slate-400 dark:bg-[#555]" />
                    <span className="text-[11px] flex-1 text-slate-500 dark:text-[#999]">{s}</span>
                    <button
                      onClick={() => handleAcceptSuggestion(s)}
                      className="text-[10px] opacity-60 hover:opacity-100 transition-opacity cursor-pointer text-emerald-500 dark:text-[#6ee7b7]"
                      style={{ background: 'none', border: 'none' }}
                    >
                      + Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dismiss */}
          <div className="flex justify-center mt-3">
            <button
              onClick={handleDismiss}
              className="px-4 py-1 rounded-lg text-[11px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666] bg-black/[0.04] dark:bg-white/[0.04]"
              style={{ border: 'none' }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {viewState === 'idle' && (
        <>
          {/* Substeps */}
          {substeps.length > 0 && (
            <div className="pb-1.5">
              <div className="mb-1.5 border-t border-black/[0.04] dark:border-white/[0.04]" />
              <div className="flex flex-col gap-0.5">
                {expanded && completedSteps.map((step) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="text-[10px] text-slate-400 dark:text-[#555]">{'\u2713'}</span>
                    <span className="text-[11px] line-through text-slate-400 dark:text-[#444]">
                      {step.text}
                    </span>
                  </div>
                ))}
                {(expanded ? incompleteSteps : incompleteSteps.slice(0, 3)).map((step, idx) => (
                  <div key={step.id} className="flex items-center gap-2 py-0.5">
                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                      style={{
                        border: '1px solid',
                        borderColor: idx === 0 && !expanded ? '#888' : '#999',
                      }} />
                    <span className={`text-[11px] ${idx === 0 && !expanded ? 'text-slate-600 dark:text-[#aaa]' : 'text-slate-400 dark:text-[#666]'}`}>
                      {step.text}
                    </span>
                  </div>
                ))}
              </div>
              {(hasMoreSteps || showExpanded) && (
                <button
                  onClick={() => setExpanded(!expanded)}
                  className="text-[10px] mt-1 cursor-pointer bg-transparent border-none transition-opacity hover:opacity-80 text-slate-400 dark:text-[#555]"
                >
                  {expanded ? 'Show less' : `Show all (${completedSteps.length + incompleteSteps.length})`}
                </button>
              )}
            </div>
          )}

          {/* Last log entry */}
          {lastLogText && (
            <div className="pb-1.5">
              <div className="mb-1.5 border-t border-black/[0.04] dark:border-white/[0.04]" />
              <p className="text-[11px] italic text-slate-400 dark:text-[#666]">
                {lastLogText.length > 80 ? lastLogText.slice(0, 80) + '...' : lastLogText}
              </p>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="pb-2">
              <p className="text-[11px] text-red-400">{error}</p>
            </div>
          )}

          {/* Record button */}
          <div className="pt-1">
            <div className="flex justify-center">
              <button
                onClick={handleStartRecording}
                className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666] bg-black/[0.04] dark:bg-white/[0.04]"
                style={{ border: 'none' }}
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
