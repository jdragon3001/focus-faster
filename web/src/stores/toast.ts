import { create } from 'zustand';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
  primary?: boolean;
}

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
  actions?: ToastAction[];
  duration?: number; // ms; 0 = persistent until dismissed
}

interface ToastState {
  toasts: Toast[];
  addToast: (message: string, type?: Toast['type']) => void;
  addActionToast: (opts: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
}

let nextId = 0;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  addToast: (message, type = 'info') => {
    const id = String(nextId++);
    set((s) => ({ toasts: [...s.toasts, { id, message, type }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3000);
  },

  addActionToast: (opts) => {
    const id = String(nextId++);
    const toast: Toast = { id, ...opts };
    set((s) => ({ toasts: [...s.toasts, toast] }));
    const duration = opts.duration ?? 8000;
    if (duration > 0) {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, duration);
    }
    return id;
  },

  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
