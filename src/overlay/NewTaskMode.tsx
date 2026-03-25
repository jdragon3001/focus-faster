import { useState, useEffect, useCallback, useRef } from 'react';
import { ipc } from '../lib/ipc';
import { startRecording, stopRecording, validateRecording } from '../lib/audio';


type State = 'recording' | 'processing' | 'done' | 'error' | 'typing';

export function NewTaskMode() {
  const [state, setState] = useState<State>('recording');
  const [taskTitle, setTaskTitle] = useState('');
  const [substeps, setSubsteps] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [typedTitle, setTypedTitle] = useState('');
  const textInputRef = useRef<HTMLInputElement>(null);
  const startedRef = useRef(false);

  // Auto-start recording on mount
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    startRecording()
      .then(() => {
        ipc.setRecording(true);
        setState('recording');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Mic access failed');
        setState('error');
      });
  }, []);

  // Listen for stop-recording from main (shortcut toggle)
  useEffect(() => {
    const unsub = ipc.onStopRecording(() => {
      if (state === 'recording') {
        handleStop();
      }
    });
    return unsub;
  }, [state]);

  const handleCancel = useCallback(async () => {
    try {
      await ipc.setRecording(false);
      await stopRecording();
    } catch { /* ignore */ }
    ipc.setOverlayMode('hidden');
  }, []);

  const handleRetry = useCallback(async () => {
    setError('');
    setState('recording');
    startedRef.current = false;
    try {
      await startRecording();
      await ipc.setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mic access failed');
      setState('error');
    }
  }, []);

  const handleSwitchToTyping = useCallback(async () => {
    try {
      await ipc.setRecording(false);
      await stopRecording();
    } catch { /* ignore */ }
    setTypedTitle('');
    setState('typing');
    setTimeout(() => textInputRef.current?.focus(), 0);
  }, []);

  const handleTextSubmit = useCallback(async () => {
    const trimmed = typedTitle.trim();
    if (!trimmed) return;
    setState('processing');
    try {
      const task = await ipc.createTask(trimmed);
      if (task) {
        setTaskTitle(task.title);
        setSubsteps([]);
        setState('done');
        const s = await ipc.getSettings();
        const ms = (s.newTaskDismiss ?? 2.5) * 1000;
        setTimeout(() => {
          ipc.setOverlayMode('hidden');
        }, ms);
      } else {
        setError('Could not create task.');
        setState('error');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
      setState('error');
    }
  }, [typedTitle]);

  const handleStop = useCallback(async () => {
    try {
      await ipc.setRecording(false);
      const recording = await stopRecording();

      // Validate recording quality before sending to Whisper
      const validationError = validateRecording(recording);
      if (validationError) {
        setError(validationError);
        setState('error');
        return;
      }

      setState('processing');

      const result = await ipc.submitNewTaskAudio(recording.buffer);

      if (result.error) {
        setError(result.error);
        setState('error');
        return;
      }

      if (result.task) {
        setTaskTitle(result.task.title ?? '');
        setSubsteps(result.substeps ?? []);
        setState('done');
        const s = await ipc.getSettings();
        const ms = (s.newTaskDismiss ?? 2.5) * 1000;
        setTimeout(() => {
          ipc.setOverlayMode('hidden');
        }, ms);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setState('error');
    }
  }, []);

  if (state === 'error') {
    return (
      <div className="flex flex-col items-center justify-center py-6 px-6 text-center gap-2">
        <p className="text-[12px] text-red-400">{error}</p>
        <div className="flex gap-2 mt-1">
          <button
            onClick={() => { ipc.setRecording(false); ipc.setOverlayMode('hidden'); }}
            className="text-[11px] cursor-pointer bg-transparent border-none px-3 py-1 text-slate-400 dark:text-[#666]"
          >
            Dismiss
          </button>
          <button
            onClick={handleRetry}
            className="text-[11px] cursor-pointer bg-transparent border-none px-3 py-1 text-slate-500 dark:text-[#aaa]"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (state === 'typing') {
    return (
      <div className="flex flex-col items-center justify-center py-6 px-6 gap-3">
        <input
          ref={textInputRef}
          type="text"
          placeholder="What are you working on?"
          value={typedTitle}
          onChange={(e) => setTypedTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleTextSubmit();
            if (e.key === 'Escape') ipc.setOverlayMode('hidden');
          }}
          className="w-full bg-transparent text-[13px] font-medium text-center outline-none text-slate-800 dark:text-[#ddd]"
          style={{ borderBottom: '1px solid rgba(128,128,128,0.25)', paddingBottom: '4px' }}
        />
        <div className="flex gap-2 mt-1">
          <button
            onClick={() => ipc.setOverlayMode('hidden')}
            className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666]"
            style={{ background: 'transparent', border: 'none' }}
          >
            Cancel
          </button>
          <button
            onClick={handleTextSubmit}
            className="px-4 py-1.5 rounded-lg text-[12px] font-medium transition-opacity hover:opacity-80 cursor-pointer text-slate-500 dark:text-[#aaa] bg-black/[0.06] dark:bg-white/[0.06]"
            style={{ border: 'none' }}
          >
            Create
          </button>
        </div>
      </div>
    );
  }

  if (state === 'recording') {
    return (
      <div className="flex flex-col items-center justify-center py-6 px-6 gap-3">
        <p
          onClick={handleSwitchToTyping}
          className="text-[13px] font-medium cursor-pointer hover:opacity-80 transition-opacity text-slate-700 dark:text-[#ddd]"
          title="Click to type instead"
        >
          What are you working on?
        </p>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full animate-pulse bg-red-400" />
          <span className="text-[11px] text-slate-400 dark:text-[#999]">Listening...</span>
        </div>
        <div className="flex gap-2 mt-1">
          <button
            onClick={handleCancel}
            className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#666]"
            style={{ background: 'transparent', border: 'none' }}
          >
            Cancel
          </button>
          <button
            onClick={handleSwitchToTyping}
            className="px-4 py-1.5 rounded-lg text-[12px] transition-opacity hover:opacity-80 cursor-pointer text-slate-400 dark:text-[#555]"
            style={{ background: 'transparent', border: 'none' }}
          >
            Type instead
          </button>
          <button
            onClick={handleStop}
            className="px-4 py-1.5 rounded-lg text-[12px] font-medium transition-opacity hover:opacity-80 cursor-pointer text-slate-500 dark:text-[#aaa] bg-black/[0.06] dark:bg-white/[0.06]"
            style={{ border: 'none' }}
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  if (state === 'processing') {
    return (
      <div className="flex flex-col items-center justify-center py-6 px-6 gap-2">
        <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin border-slate-400 dark:border-[#888]" />
        <p className="text-[11px] text-slate-400 dark:text-[#888]">Creating task...</p>
      </div>
    );
  }

  // done state — brief flash of what was created
  return (
    <div className="flex flex-col py-4 px-5 gap-2">
      <div className="flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 dark:bg-[#6ee7b7]" />
        <span className="text-[13px] font-medium text-slate-800 dark:text-[#f0f0f0]">
          {taskTitle}
        </span>
      </div>
      {substeps.length > 0 && (
        <div className="flex flex-col gap-0.5 ml-3.5 mt-1">
          {substeps.map((step, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <span
                className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                style={{ border: '1px solid #999' }}
              />
              <span className="text-[11px] text-slate-500 dark:text-[#999]">{step}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
