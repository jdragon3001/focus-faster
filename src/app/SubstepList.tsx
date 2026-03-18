import { useState, useEffect, useRef, useCallback } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { SubStep } from '../shared/types';
import { ipc } from '../lib/ipc';

interface SubstepListProps {
  taskId: string;
}

function SortableSubstep({
  step,
  editingId,
  editText,
  setEditText,
  onToggle,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onDelete,
}: {
  step: SubStep;
  editingId: string | null;
  editText: string;
  setEditText: (t: string) => void;
  onToggle: (s: SubStep) => void;
  onStartEdit: (s: SubStep) => void;
  onSaveEdit: (id: string) => void;
  onCancelEdit: () => void;
  onDelete: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    WebkitAppRegion: 'no-drag' as const,
  };

  return (
    <div
      ref={setNodeRef}
      style={style as React.CSSProperties}
      className="group flex items-start gap-2.5 px-3 py-1.5 rounded-md hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
    >
      {/* Drag handle */}
      <button
        {...attributes}
        {...listeners}
        className="mt-1 w-3 h-3 flex-shrink-0 flex items-center justify-center cursor-grab active:cursor-grabbing text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity"
        tabIndex={-1}
      >
        <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor">
          <circle cx="5" cy="3" r="1.5" />
          <circle cx="11" cy="3" r="1.5" />
          <circle cx="5" cy="8" r="1.5" />
          <circle cx="11" cy="8" r="1.5" />
          <circle cx="5" cy="13" r="1.5" />
          <circle cx="11" cy="13" r="1.5" />
        </svg>
      </button>

      <button
        onClick={() => onToggle(step)}
        className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${
          step.completed
            ? 'bg-accent-green/20 border-accent-green/40 text-accent-green'
            : 'border-slate-400 hover:border-slate-600 dark:border-slate-600 dark:hover:border-slate-400'
        }`}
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
          onBlur={() => onSaveEdit(step.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSaveEdit(step.id);
            if (e.key === 'Escape') onCancelEdit();
          }}
          className="flex-1 bg-slate-100 border border-slate-300 rounded px-2 py-0.5 text-sm text-slate-900 outline-none focus:border-slate-400 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100 dark:focus:border-slate-500"
        />
      ) : (
        <span
          onClick={() => onStartEdit(step)}
          className={`flex-1 text-sm cursor-text ${
            step.completed
              ? 'line-through text-slate-400 dark:text-slate-500'
              : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          {step.text}
        </span>
      )}

      <button
        onClick={() => onDelete(step.id)}
        className="opacity-0 group-hover:opacity-100 text-slate-600 hover:text-slate-400 transition-opacity text-xs flex-shrink-0 mt-0.5"
        title="Delete"
      >
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

export function SubstepList({ taskId }: SubstepListProps) {
  const [substeps, setSubsteps] = useState<SubStep[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [newText, setNewText] = useState('');
  const newInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const fetchSubsteps = useCallback(async () => {
    const data = await ipc.getSubsteps(taskId);
    setSubsteps(data);
    // Remove suggestions that now exist as substeps
    const existingTexts = new Set(data.map((s) => s.text.toLowerCase()));
    setSuggestions((prev) => prev.filter((s) => !existingTexts.has(s.toLowerCase())));
  }, [taskId]);

  useEffect(() => {
    fetchSubsteps();
  }, [fetchSubsteps]);

  // Listen for substep suggestions from Claude — only for this task
  useEffect(() => {
    const unsub = ipc.onSubstepSuggestions((data) => {
      if (data.taskId && data.taskId !== taskId) return;
      // Filter out suggestions that already exist as substeps
      const existingTexts = new Set(substeps.map((s) => s.text.toLowerCase()));
      const filtered = data.suggestions.filter((s) => !existingTexts.has(s.toLowerCase()));
      setSuggestions(filtered);
    });
    return unsub;
  }, [taskId, substeps]);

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

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = sorted.findIndex((s) => s.id === active.id);
    const newIndex = sorted.findIndex((s) => s.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    // Calculate new order value between neighbors
    let newOrder: number;
    if (newIndex === 0) {
      newOrder = sorted[0].order - 1000;
    } else if (newIndex === sorted.length - 1) {
      newOrder = sorted[sorted.length - 1].order + 1000;
    } else {
      const before = newIndex > oldIndex ? sorted[newIndex] : sorted[newIndex - 1];
      const after = newIndex > oldIndex ? sorted[newIndex + 1] : sorted[newIndex];
      newOrder = Math.round((before.order + after.order) / 2);
    }

    // Optimistic update
    const moved = sorted[oldIndex];
    const updated = sorted.filter((s) => s.id !== moved.id);
    updated.splice(newIndex, 0, { ...moved, order: newOrder });
    setSubsteps(updated);

    await ipc.reorderSubstep(active.id as string, newOrder);
    fetchSubsteps();
  };

  return (
    <div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={sorted.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-0.5">
            {sorted.map((step) => (
              <SortableSubstep
                key={step.id}
                step={step}
                editingId={editingId}
                editText={editText}
                setEditText={setEditText}
                onToggle={handleToggle}
                onStartEdit={handleStartEdit}
                onSaveEdit={handleSaveEdit}
                onCancelEdit={() => setEditingId(null)}
                onDelete={handleDelete}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="mt-2 px-3">
        <input
          ref={newInputRef}
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAdd();
          }}
          placeholder="+ Add a step..."
          className="w-full bg-transparent border-none text-sm text-slate-600 placeholder:text-slate-400 dark:text-slate-300 dark:placeholder:text-slate-600 outline-none py-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        />
      </div>

      {/* Suggested substeps from Claude */}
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
