import { useState, useEffect } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { TaskRail } from './TaskRail';
import { TaskDetail } from './TaskDetail';
import { EmptyState } from './EmptyState';
import { ToastContainer } from './Toast';

export function App() {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const tasks = useStore((s) => s.tasks);
  const currentTaskId = useStore((s) => s.currentTaskId);

  // Fetch tasks on mount and keep store in sync
  useEffect(() => {
    ipc.getTasks();
  }, []);

  // Auto-select a task: prefer currentTaskId, then first task
  useEffect(() => {
    if (tasks.length === 0) {
      setSelectedTaskId(null);
      return;
    }
    // If selectedTaskId is still valid, keep it
    if (selectedTaskId && tasks.some((t) => t.id === selectedTaskId)) {
      return;
    }
    // Otherwise pick the current task, or the first task
    if (currentTaskId && tasks.some((t) => t.id === currentTaskId)) {
      setSelectedTaskId(currentTaskId);
    } else {
      setSelectedTaskId(tasks[0].id);
    }
  }, [tasks, currentTaskId, selectedTaskId]);

  const hasTasks = tasks.length > 0;

  return (
    <div className="h-screen flex bg-slate-900 text-slate-100 overflow-hidden">
      <div className="w-60 flex-shrink-0 flex flex-col bg-slate-950 border-r border-white/5">
        <TaskRail
          selectedTaskId={selectedTaskId}
          onSelectTask={setSelectedTaskId}
        />
      </div>
      {hasTasks && selectedTaskId ? (
        <TaskDetail key={selectedTaskId} taskId={selectedTaskId} />
      ) : (
        <EmptyState />
      )}
      <ToastContainer />
    </div>
  );
}
