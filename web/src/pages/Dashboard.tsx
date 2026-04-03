import { useEffect } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { sseClient } from '../lib/sse';
import { TaskList } from '../components/TaskList';
import { TaskDetail } from '../components/TaskDetail';
import type { Task, SubStep, Session, LogEntry } from '../types';

export function Dashboard() {
  const { fetchTasks, fetchGroups, handleTaskCreated, handleTaskUpdated, handleTaskDeleted } = useTasksStore();
  const detail = useTaskDetailStore();
  const fetchSettings = useSettingsStore((s) => s.fetchSettings);

  useEffect(() => {
    fetchTasks();
    fetchGroups();
    fetchSettings();
  }, [fetchTasks, fetchGroups, fetchSettings]);

  // Wire up SSE events
  useEffect(() => {
    const unsubs = [
      sseClient.subscribe('task-created', (d) => handleTaskCreated((d as { task: Task }).task)),
      sseClient.subscribe('task-updated', (d) => handleTaskUpdated((d as { task: Task }).task)),
      sseClient.subscribe('task-deleted', (d) => handleTaskDeleted((d as { taskId: string }).taskId)),
      sseClient.subscribe('substep-created', (d) => detail.handleSubstepCreated(d as { taskId: string; substep: SubStep })),
      sseClient.subscribe('substep-updated', (d) => detail.handleSubstepUpdated(d as { taskId: string; substep: SubStep })),
      sseClient.subscribe('substep-deleted', (d) => detail.handleSubstepDeleted(d as { taskId: string; substepId: string })),
      sseClient.subscribe('session-started', (d) => detail.handleSessionStarted(d as { taskId: string; session: Session })),
      sseClient.subscribe('session-ended', (d) => detail.handleSessionEnded(d as { taskId: string; session: Session })),
      sseClient.subscribe('session-summary', (d) => detail.handleSessionSummary(d as { taskId: string; session: Session })),
      sseClient.subscribe('log-entry-created', (d) => detail.handleLogEntryCreated(d as { taskId: string; entry: LogEntry })),
      sseClient.subscribe('log-entry-updated', (d) => detail.handleLogEntryUpdated(d as { taskId: string; entry: LogEntry })),
      sseClient.subscribe('log-entry-deleted', (d) => detail.handleLogEntryDeleted(d as { taskId: string; entryId: string })),
      sseClient.subscribe('transcript-analyzed', (d) => detail.handleTranscriptAnalyzed(d as { taskId: string; entryId: string; cleaned_text: string })),
    ];

    return () => unsubs.forEach((u) => u());
  }, [handleTaskCreated, handleTaskUpdated, handleTaskDeleted, detail]);

  return (
    <div className="h-screen flex overflow-hidden">
      <TaskList />
      <TaskDetail />
    </div>
  );
}
