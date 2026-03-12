import { useState, useEffect, useRef, useCallback } from 'react';
import type { SubStep } from '../shared/types';
import { ipc } from '../lib/ipc';

interface SubstepListProps {
  taskId: string;
}

export function SubstepList({ taskId }: SubstepListProps) {
  const [substeps, setSubsteps] = useState<SubStep[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [newText, setNewText] = useState('');
  const newInputRef = useRef<HTMLInputElement>(null);

  const fetchSubsteps = useCallback(async () => {
    const data = await ipc.getSubsteps(taskId);
    setSubsteps(data);
  }, [taskId]);

  useEffect(() => {
    fetchSubsteps();
  }, [fetchSubsteps]);

  // Listen for substep suggestions from Claude
  useEffect(() => {
    const unsub = ipc.onSubstepSuggestions((data) => {
      setSuggestions(data.suggestions);
    });
    return unsub;
  }, []);

  // Clear suggestions when task changes
  useEffect(() => {
    setSuggestions([]);
  }, [taskId]);

  // Listen for data-changed events to refresh substeps
  useEffect(() => {
    const unsub = ipc.onDataChanged((data) => {
      if (data.type === 'substeps' && data.taskId === taskId) {
        fetchSubsteps();
      }
    });
    return unsub;
  }, [taskId, fetchSubsteps]);

  // Sort: incomplete first (by order), then completed (by order)
  const sorted = [...substeps].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return a.order - b.order;
  });

  const handleToggle = async (substep: SubStep) => {
    const nowCompleted = !substep.completed;
    await ipc.updateSubstep(substep.id, {
      completed: nowCompleted,
      completed_at: nowCompleted ? new Date().toISOString() : null,
    });
    fetchSubsteps();
  };

  const handleStartEdit = (substep: SubStep) => {
    setEditingId(substep.id);
    setEditText(substep.text);
  };

  const handleSaveEdit = async (id: string) => {
    const trimmed = editText.trim();
    if (trimmed) {
      await ipc.updateSubstep(id, { text: trimmed });
    }
    setEditingId(null);
    fetchSubsteps();
  };

  const handleDelete = async (id: string) => {
    await ipc.deleteSubstep(id);
    fetchSubsteps();
  };

  const handleAdd = async () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    await ipc.createSubstep(taskId, trimmed);
    setNewText('');
    fetchSubsteps();
    newInputRef.current?.focus();
  };

  const handleAcceptSuggestion = async (text: string) => {
    await ipc.createSubstep(taskId, text);
    setSuggestions((prev) => prev.filter((s) => s !== text));
    fetchSubsteps();
  };

  return (
    <div>
      <div className="space-y-0.5">
        {sorted.map((step) => (
          <div
            key={step.id}
            className="group flex items-start gap-2.5 px-3 py-1.5 rounded-md hover:bg-white/[0.03] transition-colors"
          >
            <button
              onClick={() => handleToggle(step)}
              className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${
                step.completed
                  ? 'bg-accent-green/20 border-accent-green/40 text-accent-green'
                  : 'border-slate-600 hover:border-slate-400'
              }`}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              {step.completed && (
                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              )}
            </button>

            {editingId === step.id ? (
              <input
                autoFocus
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onBlur={() => handleSaveEdit(step.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveEdit(step.id);
                  if (e.key === 'Escape') setEditingId(null);
                }}
                className="flex-1 bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-sm text-slate-100 outline-none focus:border-slate-500"
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              />
            ) : (
              <span
                onClick={() => handleStartEdit(step)}
                className={`flex-1 text-sm cursor-text ${
                  step.completed
                    ? 'line-through text-slate-500'
                    : 'text-slate-200'
                }`}
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              >
                {step.text}
              </span>
            )}

            <button
              onClick={() => handleDelete(step.id)}
              className="opacity-0 group-hover:opacity-100 text-slate-600 hover:text-slate-400 transition-opacity text-xs flex-shrink-0 mt-0.5"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              title="Delete"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>

      <div className="mt-2 px-3">
        <input
          ref={newInputRef}
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAdd();
          }}
          placeholder="+ Add a step..."
          className="w-full bg-transparent border-none text-sm text-slate-300 placeholder:text-slate-600 outline-none py-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        />
      </div>

      {/* Suggested substeps from Claude */}
      {suggestions.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {suggestions.map((text, idx) => (
            <div
              key={idx}
              className="group flex items-start gap-2.5 px-3 py-1.5 rounded-md"
              style={{
                border: '1px dashed rgba(255, 255, 255, 0.1)',
                background: 'rgba(255, 255, 255, 0.01)',
              }}
            >
              <button
                onClick={() => handleAcceptSuggestion(text)}
                className="mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors border-slate-600 hover:border-accent-green hover:text-accent-green text-slate-600"
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                title="Accept suggestion"
              >
                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </button>
              <span className="flex-1 text-sm text-slate-500 italic">
                {text}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
