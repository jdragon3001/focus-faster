import { useState, useEffect } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { TaskRail } from './TaskRail';
import { TaskDetail } from './TaskDetail';
import { EmptyState } from './EmptyState';
import { Settings } from './Settings';
import { Reports } from './Reports';
import { ToastContainer } from './Toast';
import { VoiceCommandButton } from './VoiceCommandButton';

export function App() {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showReports, setShowReports] = useState(false);
  const tasks = useStore((s) => s.tasks);

  // Fetch tasks on mount and keep store in sync
  useEffect(() => {
    ipc.getTasks();
  }, []);

  // Auto-select a task when no valid selection exists
  useEffect(() => {
    if (tasks.length === 0) {
      setSelectedTaskId(null);
      return;
    }
    // If selectedTaskId is still valid, keep it
    if (selectedTaskId && tasks.some((t) => t.id === selectedTaskId)) {
      return;
    }
    // Otherwise pick the first task
    setSelectedTaskId(tasks[0].id);
  }, [tasks, selectedTaskId]);

  const hasTasks = tasks.length > 0;

  return (
    <div className="h-screen flex bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 overflow-hidden">
      <div className="w-60 flex-shrink-0 flex flex-col bg-slate-50 dark:bg-slate-950 border-r border-slate-200 dark:border-white/5">
        <TaskRail
          selectedTaskId={selectedTaskId}
          onSelectTask={(id) => { setSelectedTaskId(id); setShowSettings(false); setShowReports(false); ipc.setCurrentTask(id); }}
          onShowSettings={() => { setShowSettings(true); setShowReports(false); }}
          onShowReports={() => { setShowReports(true); setShowSettings(false); }}
        />
      </div>
      {showReports ? (
        <Reports onClose={() => setShowReports(false)} />
      ) : showSettings ? (
        <Settings onClose={() => setShowSettings(false)} />
      ) : hasTasks && selectedTaskId ? (
        <TaskDetail key={selectedTaskId} taskId={selectedTaskId} />
      ) : (
        <EmptyState />
      )}
      <ToastContainer />
      <VoiceCommandButton />
    </div>
  );
}
