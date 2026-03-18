import { useState, useEffect, useCallback, useRef } from 'react';
import { ipc } from '../lib/ipc';

interface ToastItem {
  id: string;
  substepId: string;
  substepText: string;
  createdAt: number;
}

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const unsub = ipc.onCompletionSuggestion((data) => {
      const id = `${data.substepId}-${Date.now()}`;
      const toast: ToastItem = {
        id,
        substepId: data.substepId,
        substepText: data.substepText,
        createdAt: Date.now(),
      };

      setToasts((prev) => [...prev, toast]);

      // Auto-dismiss after 10 seconds
      const timer = setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        timersRef.current.delete(id);
      }, 10000);
      timersRef.current.set(id, timer);
    });

    return () => {
      unsub();
      // Clear all timers on unmount
      for (const timer of timersRef.current.values()) {
        clearTimeout(timer);
      }
    };
  }, []);

  const handleAccept = useCallback(async (toast: ToastItem) => {
    await ipc.updateSubstep(toast.substepId, {
      completed: true,
      completed_at: new Date().toISOString(),
    });
    setToasts((prev) => prev.filter((t) => t.id !== toast.id));
    const timer = timersRef.current.get(toast.id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(toast.id);
    }
  }, []);

  const handleDismiss = useCallback((toast: ToastItem) => {
    setToasts((prev) => prev.filter((t) => t.id !== toast.id));
    const timer = timersRef.current.get(toast.id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(toast.id);
    }
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="rounded-lg px-4 py-3 shadow-lg border border-slate-200 bg-white/95 dark:border-white/[0.08] dark:bg-slate-800/[0.97] animate-in slide-in-from-right"
          style={{ backdropFilter: 'blur(12px)' }}
        >
          <p className="text-sm text-slate-700 dark:text-slate-200 mb-3 leading-relaxed">
            It sounds like you completed{' '}
            <span className="font-medium text-accent-green">
              &lsquo;{toast.substepText}&rsquo;
            </span>{' '}
            &mdash; mark it done?
          </p>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => handleDismiss(toast)}
              className="px-3 py-1.5 rounded-md text-xs text-slate-500 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-white/5 transition-colors"
            >
              Dismiss
            </button>
            <button
              onClick={() => handleAccept(toast)}
              className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
              style={{
                background: 'rgba(134, 239, 172, 0.15)',
                color: '#86efac',
                border: '1px solid rgba(134, 239, 172, 0.25)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(134, 239, 172, 0.25)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(134, 239, 172, 0.15)';
              }}
            >
              Accept
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
