import { useToastStore } from '../stores/toast';

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          onClick={() => removeToast(toast.id)}
          className={`
            rounded-lg px-4 py-3 shadow-lg border cursor-pointer
            dark:border-white/[0.08] dark:bg-slate-800/[0.97] bg-white/95 border-slate-200
            backdrop-blur-xl text-sm max-w-sm
            ${toast.type === 'error' ? 'text-accent-rose' : toast.type === 'success' ? 'text-accent-green' : 'text-text-secondary'}
          `}
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}
