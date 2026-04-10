import { useToastStore } from '../stores/toast';

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 max-w-sm sm:max-w-md ml-auto pointer-events-none">
      {toasts.map((toast) => {
        const hasActions = toast.actions && toast.actions.length > 0;
        return (
          <div
            key={toast.id}
            className={`
              pointer-events-auto rounded-lg px-4 py-3 shadow-lg border
              dark:border-white/[0.08] dark:bg-slate-800/[0.97] bg-white/95 border-slate-200
              backdrop-blur-xl text-sm
              ${toast.type === 'error' ? 'text-accent-rose' : toast.type === 'success' ? 'text-accent-green' : 'text-text-secondary'}
            `}
          >
            <div
              className={hasActions ? '' : 'cursor-pointer'}
              onClick={hasActions ? undefined : () => removeToast(toast.id)}
            >
              {toast.message}
            </div>
            {hasActions && (
              <div className="mt-2 flex flex-wrap gap-2 justify-end">
                {toast.actions!.map((action, idx) => (
                  <button
                    key={idx}
                    onClick={async () => {
                      await action.onClick();
                      removeToast(toast.id);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      action.primary
                        ? 'bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                    }`}
                  >
                    {action.label}
                  </button>
                ))}
                <button
                  onClick={() => removeToast(toast.id)}
                  className="px-2.5 py-1 rounded-md text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
