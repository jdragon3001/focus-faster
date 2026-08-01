import { useState, useRef, useMemo } from 'react';
import { useTaskDetailStore } from '../stores/task-detail';
import { ConfirmDialog } from './ConfirmDialog';

export function SubstepList({ taskId }: { taskId: string }) {
  const substeps = useTaskDetailStore((s) => s.substeps);
  const createSubstep = useTaskDetailStore((s) => s.createSubstep);
  const updateSubstep = useTaskDetailStore((s) => s.updateSubstep);
  const deleteSubstep = useTaskDetailStore((s) => s.deleteSubstep);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [newText, setNewText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const newInputRef = useRef<HTMLInputElement>(null);

  const sorted = useMemo(
    () =>
      [...substeps].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return a.sort_order - b.sort_order;
      }),
    [substeps],
  );

  const handleAdd = async () => {
    const text = newText.trim();
    if (!text) return;
    await createSubstep(taskId, text);
    setNewText('');
    newInputRef.current?.focus();
  };

  const startEdit = (id: string, text: string) => {
    setEditingId(id);
    setEditText(text);
  };

  const saveEdit = async (id: string) => {
    const text = editText.trim();
    if (text) await updateSubstep(id, { text });
    setEditingId(null);
  };

  return (
    <div>
      <div className="text-xs md:text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-2">Sub-steps</div>
      <div className="space-y-0.5">
        {sorted.map((s) => (
          <div key={s.id} className="group/step flex items-start gap-2.5 px-3 py-2.5 md:py-1.5 rounded-md hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
            <button
              onClick={() => updateSubstep(s.id, {
                completed: !s.completed,
                completed_at: s.completed ? null : new Date().toISOString(),
              })}
              className={`mt-0.5 w-5 h-5 md:w-4 md:h-4 rounded border flex-shrink-0 flex items-center justify-center text-[10px] transition-colors ${
                s.completed
                  ? 'bg-accent-green/20 border-accent-green/40 text-accent-green'
                  : 'border-slate-400 dark:border-slate-600 hover:border-accent-blue/50'
              }`}
            >
              {s.completed && (
                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              )}
            </button>

            {editingId === s.id ? (
              <input
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onBlur={() => saveEdit(s.id)}
                onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(s.id); if (e.key === 'Escape') setEditingId(null); }}
                autoFocus
                className="flex-1 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 rounded-md px-2 py-0.5 text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600"
              />
            ) : (
              <span
                onClick={() => startEdit(s.id, s.text)}
                className={`flex-1 text-sm cursor-text ${
                  s.completed ? 'line-through text-slate-400 dark:text-slate-600' : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {s.text}
              </span>
            )}

            <button
              onClick={() => setPendingDeleteId(s.id)}
              aria-label={`Delete sub-step: ${s.text}`}
              className="opacity-60 md:opacity-0 md:group-hover/step:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity flex-shrink-0 mt-0.5"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>

      {/* Add substep */}
      <div className="mt-2 px-3">
        <input
          ref={newInputRef}
          type="text"
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleAdd(); }}
          placeholder="+ Add a step..."
          className="w-full bg-slate-50 dark:bg-slate-800/30 md:bg-transparent text-sm text-slate-600 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 outline-none py-2 md:py-1 px-3 md:px-2 rounded-lg md:rounded-none"
        />
      </div>

      {pendingDeleteId && (
        <ConfirmDialog
          title="Delete this sub-step?"
          message="This cannot be undone."
          onConfirm={async () => {
            await deleteSubstep(pendingDeleteId);
            setPendingDeleteId(null);
          }}
          onCancel={() => setPendingDeleteId(null)}
        />
      )}
    </div>
  );
}
