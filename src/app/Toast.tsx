import { useState, useEffect, useCallback, useRef } from 'react';
import { ipc } from '../lib/ipc';

type ToastKind =
  | { kind: 'completion'; substepId: string; substepText: string }
  | { kind: 'mismatch'; entryId: string; suggestedTaskId: string; suggestedTaskTitle: string }
  | { kind: 'duplicate'; newTaskId: string; newTaskTitle: string; existingTaskId: string; existingTaskTitle: string };

interface ToastItem {
  id: string;
  createdAt: number;
  payload: ToastKind;
}

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const push = useCallback((payload: ToastKind, ttl = 10_000) => {
    const id = `${payload.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, createdAt: Date.now(), payload }]);
    const timer = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      timersRef.current.delete(id);
    }, ttl);
    timersRef.current.set(id, timer);
  }, []);

  useEffect(() => {
    const unsubs = [
      ipc.onCompletionSuggestion?.((data) => push({ kind: 'completion', substepId: data.substepId, substepText: data.substepText })),
      window.electronAPI.onTaskMismatch?.((data) => push({
        kind: 'mismatch',
        entryId: data.entryId,
        suggestedTaskId: data.suggestedTaskId,
        suggestedTaskTitle: data.suggestedTaskTitle,
      }, 14_000)),
      window.electronAPI.onPossibleDuplicate?.((data) => push({
        kind: 'duplicate',
        newTaskId: data.newTaskId,
        newTaskTitle: data.newTaskTitle,
        existingTaskId: data.existingTaskId,
        existingTaskTitle: data.existingTaskTitle,
      }, 14_000)),
    ];

    return () => {
      for (const u of unsubs) u?.();
      for (const timer of timersRef.current.values()) clearTimeout(timer);
    };
  }, [push]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const handleCompletion = useCallback(async (toast: ToastItem) => {
    if (toast.payload.kind !== 'completion') return;
    await ipc.updateSubstep(toast.payload.substepId, {
      completed: true,
      completed_at: new Date().toISOString(),
    });
    dismiss(toast.id);
  }, [dismiss]);

  const handleSwitchView = useCallback(async (toast: ToastItem) => {
    if (toast.payload.kind !== 'mismatch' && toast.payload.kind !== 'duplicate') return;
    const targetId = toast.payload.kind === 'mismatch' ? toast.payload.suggestedTaskId : toast.payload.existingTaskId;
    await ipc.setCurrentTask(targetId);
    dismiss(toast.id);
  }, [dismiss]);

  const handleUseExisting = useCallback(async (toast: ToastItem) => {
    if (toast.payload.kind !== 'duplicate') return;
    await ipc.deleteTask(toast.payload.newTaskId);
    await ipc.setCurrentTask(toast.payload.existingTaskId);
    dismiss(toast.id);
  }, [dismiss]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      {toasts.map((toast) => {
        if (toast.payload.kind === 'completion') {
          const { substepText } = toast.payload;
          return (
            <ToastCard key={toast.id}>
              <p className="text-sm text-slate-700 dark:text-slate-200 mb-3 leading-relaxed">
                It sounds like you completed{' '}
                <span className="font-medium text-accent-green">&lsquo;{substepText}&rsquo;</span>{' '}
                &mdash; mark it done?
              </p>
              <div className="flex gap-2 justify-end">
                <button onClick={() => dismiss(toast.id)} className={dismissBtn}>Dismiss</button>
                <button onClick={() => handleCompletion(toast)} className={acceptBtn}>Accept</button>
              </div>
            </ToastCard>
          );
        }
        if (toast.payload.kind === 'mismatch') {
          const { suggestedTaskTitle } = toast.payload;
          return (
            <ToastCard key={toast.id}>
              <p className="text-sm text-slate-700 dark:text-slate-200 mb-3 leading-relaxed">
                Sounds like this belongs to{' '}
                <span className="font-medium text-accent-purple">&lsquo;{suggestedTaskTitle}&rsquo;</span>. Switch?
              </p>
              <div className="flex gap-2 justify-end">
                <button onClick={() => dismiss(toast.id)} className={dismissBtn}>Keep here</button>
                <button onClick={() => handleSwitchView(toast)} className={acceptBtn}>Switch to it</button>
              </div>
            </ToastCard>
          );
        }
        const { newTaskTitle, existingTaskTitle } = toast.payload;
        return (
          <ToastCard key={toast.id}>
            <p className="text-sm text-slate-700 dark:text-slate-200 mb-3 leading-relaxed">
              &lsquo;{newTaskTitle}&rsquo; sounds like{' '}
              <span className="font-medium text-accent-purple">&lsquo;{existingTaskTitle}&rsquo;</span>. Use the existing one?
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => dismiss(toast.id)} className={dismissBtn}>Keep both</button>
              <button onClick={() => handleUseExisting(toast)} className={acceptBtn}>Use existing</button>
            </div>
          </ToastCard>
        );
      })}
    </div>
  );
}

function ToastCard({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="rounded-lg px-4 py-3 shadow-lg border border-slate-200 bg-white/95 dark:border-white/[0.08] dark:bg-slate-800/[0.97] animate-in slide-in-from-right"
      style={{ backdropFilter: 'blur(12px)' }}
    >
      {children}
    </div>
  );
}

const dismissBtn =
  'px-3 py-1.5 rounded-md text-xs text-slate-500 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-white/5 transition-colors';

const acceptBtn =
  'px-3 py-1.5 rounded-md text-xs font-medium bg-accent-purple/15 text-accent-purple hover:bg-accent-purple/25 border border-accent-purple/25 transition-colors';
