import { ipc } from '../lib/ipc';

export function EmptyState() {
  const handleCreate = () => {
    ipc.showOverlay('new-task');
  };

  return (
    <div className="flex-1 flex items-center justify-center select-none">
      <div className="text-center max-w-sm">
        <h2 className="text-2xl font-semibold text-slate-800 dark:text-slate-100 mb-3">
          What are you working on?
        </h2>
        <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed mb-8">
          Create your first task to get started.
          <br />
          Press{' '}
          <kbd className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 text-xs font-mono">
            &#8997;N
          </kbd>{' '}
          or click below.
        </p>
        <button
          onClick={handleCreate}
          className="px-5 py-2.5 rounded-lg bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 transition-colors text-sm font-medium"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          + Create a Task
        </button>
      </div>
    </div>
  );
}
