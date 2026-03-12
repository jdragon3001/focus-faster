import { useState, useRef, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';

export function NewTaskMode() {
  const [title, setTitle] = useState('');
  const [stepInput, setStepInput] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const addStep = useCallback(() => {
    const trimmed = stepInput.trim();
    if (trimmed) {
      setSteps((prev) => [...prev, trimmed]);
      setStepInput('');
    }
  }, [stepInput]);

  const removeStep = useCallback((index: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleStepKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addStep();
      }
    },
    [addStep]
  );

  const handleSubmit = useCallback(async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle || isSubmitting) return;

    setIsSubmitting(true);

    try {
      const task = await ipc.createTask(trimmedTitle);
      if (!task) {
        setIsSubmitting(false);
        return;
      }

      await ipc.startSession(task.id);

      for (const stepText of steps) {
        await ipc.createSubstep(task.id, stepText);
      }

      await ipc.setCurrentTask(task.id);
      await ipc.setOverlayMode('task');
    } catch {
      setIsSubmitting(false);
    }
  }, [title, steps, isSubmitting]);

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && e.metaKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit]
  );

  return (
    <div className="flex flex-col gap-0 p-4">
      {/* Header */}
      <h2 className="text-sm font-semibold mb-3" style={{ color: '#e2e8f0' }}>
        New Task
      </h2>

      <div className="mb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />

      {/* Title input */}
      <input
        ref={titleRef}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={handleTitleKeyDown}
        placeholder="What are you working on?"
        className="w-full px-3 py-2.5 rounded-lg text-sm outline-none transition-all duration-200"
        style={{
          background: 'rgba(255,255,255,0.05)',
          color: '#e2e8f0',
          border: '1px solid rgba(255,255,255,0.1)',
          caretColor: '#7dd3fc',
        }}
        onFocus={(e) => {
          e.currentTarget.style.borderColor = 'rgba(125, 211, 252, 0.4)';
        }}
        onBlur={(e) => {
          e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)';
        }}
      />

      {/* Substeps */}
      <div className="mt-4">
        <p className="text-xs mb-2" style={{ color: '#64748b' }}>
          Sub-steps (optional)
        </p>

        {/* Step input */}
        <input
          type="text"
          value={stepInput}
          onChange={(e) => setStepInput(e.target.value)}
          onKeyDown={handleStepKeyDown}
          placeholder="Add a step..."
          className="w-full px-3 py-2 rounded-lg text-sm outline-none transition-all duration-200"
          style={{
            background: 'rgba(255,255,255,0.05)',
            color: '#e2e8f0',
            border: '1px solid rgba(255,255,255,0.1)',
            caretColor: '#7dd3fc',
          }}
          onFocus={(e) => {
            e.currentTarget.style.borderColor = 'rgba(125, 211, 252, 0.4)';
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)';
          }}
        />

        {/* Step list */}
        {steps.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {steps.map((step, i) => (
              <div
                key={i}
                className="flex items-center justify-between px-3 py-1.5 rounded-md group"
                style={{ background: 'rgba(255,255,255,0.03)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="w-1 h-1 rounded-full" style={{ background: '#64748b' }} />
                  <span className="text-xs" style={{ color: '#94a3b8' }}>
                    {step}
                  </span>
                </div>
                <button
                  onClick={() => removeStep(i)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-xs cursor-pointer bg-transparent border-none px-1"
                  style={{ color: '#64748b' }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = '#fda4af'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = '#64748b'; }}
                >
                  {'\u00D7'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Submit button */}
      <div className="mt-4">
        <div className="mb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }} />
        <button
          onClick={handleSubmit}
          disabled={!title.trim() || isSubmitting}
          className="w-full py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer"
          style={{
            background: title.trim()
              ? 'rgba(125, 211, 252, 0.15)'
              : 'rgba(255,255,255,0.03)',
            color: title.trim() ? '#7dd3fc' : '#475569',
            border: `1px solid ${title.trim() ? 'rgba(125, 211, 252, 0.25)' : 'rgba(255,255,255,0.06)'}`,
            cursor: title.trim() ? 'pointer' : 'default',
          }}
          onMouseEnter={(e) => {
            if (title.trim()) {
              e.currentTarget.style.background = 'rgba(125, 211, 252, 0.25)';
            }
          }}
          onMouseLeave={(e) => {
            if (title.trim()) {
              e.currentTarget.style.background = 'rgba(125, 211, 252, 0.15)';
            }
          }}
        >
          {isSubmitting ? 'Starting...' : 'Start Task'}
        </button>
      </div>
    </div>
  );
}
