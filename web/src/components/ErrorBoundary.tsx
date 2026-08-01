import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Without this, any render-time exception white-screens the whole SPA with no
 * recovery path. Class component because React has no hook equivalent.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled render error', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center bg-white dark:bg-[#0a0a0c]"
      >
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Something went wrong
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm">
          Your work is saved. Reloading usually clears this.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-lg text-sm font-medium bg-accent-blue text-slate-900 hover:opacity-90 transition-opacity"
        >
          Reload
        </button>
      </div>
    );
  }
}
