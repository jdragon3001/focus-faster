import { useState, useEffect, useRef } from 'react';
import { useTaskDetailStore } from '../stores/task-detail';
import { sseClient } from '../lib/sse';

export function SubstepList({ taskId }: { taskId: string }) {
  const { substeps, createSubstep, updateSubstep, deleteSubstep } = useTaskDetailStore();
  const [newText, setNewText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const newInputRef = useRef<HTMLInputElement>(null);

  // Listen for Claude substep suggestions
  useEffect(() => {
    const unsub = sseClient.subscribe('substep-suggestions', (data) => {
      const d = data as { taskId: string; suggestions: string[] };
      if (d.taskId !== taskId) return;
      const existingTexts = new Set(substeps.map((s) => s.text.toLowerCase()));
      setSuggestions(d.suggestions.filter((s) => !existingTexts.has(s.toLowerCase())));
    });
    return unsub;
  }, [taskId, substeps]);

  // Clear suggestions when task changes
  useEffect(() => {
    setSuggestions([]);
  }, [taskId]);

  const sorted = [...substeps].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return a.order - b.order;
  });

  const handleAdd = async () => {
    const text = newText.trim();
    if (!text) return;
    await createSubstep(taskId, text);
    setNewText('');
    newInputRef.current?.focus();
  };

  const handleAcceptSuggestion = async (text: string) => {
    await createSubstep(taskId, text);
    setSuggestions((prev) => prev.filter((s) => s !== text));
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
      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-2">Sub-steps</div>
      <div className="space-y-0.5">
        {sorted.map((s) => (
          <div key={s.id} className="group/step flex items-start gap-2.5 px-3 py-1.5 rounded-md hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
            <button
              onClick={() => updateSubstep(s.id, {
                completed: !s.completed,
                completed_at: s.completed ? null : new Date().toISOString(),
              })}
              className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center text-[10px] transition-colors ${
                s.completed
                  ? 'bg-accent-green/20 border-accent-green/40 text-accent-green'
                  : 'border-slate-400 dark:border-slate-600 hover:border-accent-purple/50'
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
              onClick={() => deleteSubstep(s.id)}
              className="opacity-0 group-hover/step:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity flex-shrink-0 mt-0.5"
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
          className="w-full bg-transparent text-sm text-slate-600 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 outline-none py-1"
        />
      </div>

      {/* Claude suggestions */}
      {suggestions.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {suggestions.map((text, idx) => (
            <div
              key={idx}
              className="group flex items-start gap-2.5 px-3 py-1.5 rounded-md border border-dashed border-slate-300 bg-slate-50 dark:border-white/10 dark:bg-white/[0.01]"
            >
              <button
                onClick={() => handleAcceptSuggestion(text)}
                className="mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors border-slate-600 hover:border-accent-green hover:text-accent-green text-slate-600"
                title="Accept suggestion"
              >
                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </button>
              <span className="flex-1 text-sm text-slate-500 italic">{text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
