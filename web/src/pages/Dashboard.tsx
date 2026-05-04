import { useEffect } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { useToastStore } from '../stores/toast';
import { useVoiceCommandStore } from '../stores/voice-command';
import { sseClient } from '../lib/sse';
import { api } from '../lib/api';
import { TaskList } from '../components/TaskList';
import { TaskDetail } from '../components/TaskDetail';
import { VoiceCommandButton } from '../components/VoiceCommandButton';
import type { Task, SubStep, Session, LogEntry } from '../types';

interface TaskMismatchEvent {
  entryId: string;
  currentTaskId: string;
  suggestedTaskId: string;
  suggestedTaskTitle: string;
  confidence: number;
}

interface PossibleDuplicateEvent {
  newTaskId: string;
  newTaskTitle: string;
  existingTaskId: string;
  existingTaskTitle: string;
  confidence: number;
}

export function Dashboard() {
  const { fetchTasks, fetchGroups, handleTaskCreated, handleTaskUpdated, handleTaskDeleted, handleGroupCreated, handleGroupUpdated, handleGroupDeleted } = useTasksStore();
  const currentTaskId = useTasksStore((s) => s.currentTaskId);
  const fetchSettings = useSettingsStore((s) => s.fetchSettings);

  useEffect(() => {
    fetchTasks();
    fetchGroups();
    fetchSettings();
  }, [fetchTasks, fetchGroups, fetchSettings]);

  // Wire up SSE events — use getState() for stable references so the effect
  // doesn't re-subscribe on every store update (which could drop events).
  useEffect(() => {
    const addActionToast = useToastStore.getState().addActionToast;
    const setCurrentTask = useTasksStore.getState().setCurrentTask;
    const deleteTask = useTasksStore.getState().deleteTask;

    const unsubs = [
      sseClient.subscribe('task-created', (d) => handleTaskCreated((d as { task: Task }).task)),
      sseClient.subscribe('task-updated', (d) => handleTaskUpdated((d as { task: Task }).task)),
      sseClient.subscribe('task-deleted', (d) => handleTaskDeleted((d as { taskId: string }).taskId)),
      sseClient.subscribe('group-created', (d) => handleGroupCreated((d as { group: { id: string; name: string; color: string | null; order: number; is_default: boolean; created_at: string; user_id: string } }).group)),
      sseClient.subscribe('group-updated', (d) => handleGroupUpdated((d as { group: { id: string; name: string; color: string | null; order: number; is_default: boolean; created_at: string; user_id: string } }).group)),
      sseClient.subscribe('group-deleted', (d) => handleGroupDeleted((d as { groupId: string }).groupId)),
      sseClient.subscribe('substep-created', (d) => useTaskDetailStore.getState().handleSubstepCreated(d as { taskId: string; substep: SubStep })),
      sseClient.subscribe('substep-updated', (d) => useTaskDetailStore.getState().handleSubstepUpdated(d as { taskId: string; substep: SubStep })),
      sseClient.subscribe('substep-deleted', (d) => useTaskDetailStore.getState().handleSubstepDeleted(d as { taskId: string; substepId: string })),
      sseClient.subscribe('session-started', (d) => useTaskDetailStore.getState().handleSessionStarted(d as { taskId: string; session: Session })),
      sseClient.subscribe('session-ended', (d) => useTaskDetailStore.getState().handleSessionEnded(d as { taskId: string; session: Session })),
      sseClient.subscribe('session-summary', (d) => useTaskDetailStore.getState().handleSessionSummary(d as { taskId: string; session: Session })),
      sseClient.subscribe('log-entry-created', (d) => useTaskDetailStore.getState().handleLogEntryCreated(d as { taskId: string; entry: LogEntry })),
      sseClient.subscribe('log-entry-updated', (d) => useTaskDetailStore.getState().handleLogEntryUpdated(d as { taskId: string; entry: LogEntry })),
      sseClient.subscribe('log-entry-deleted', (d) => useTaskDetailStore.getState().handleLogEntryDeleted(d as { taskId: string; entryId: string })),
      sseClient.subscribe('transcript-analyzed', (d) => useTaskDetailStore.getState().handleTranscriptAnalyzed(d as { taskId: string; entryId: string; cleaned_text: string })),
      sseClient.subscribe('task-mismatch', (d) => {
        const event = d as TaskMismatchEvent;
        const addToast = useToastStore.getState().addToast;
        addActionToast({
          type: 'info',
          message: `Sounds like this belongs to "${event.suggestedTaskTitle}". Move it?`,
          duration: 12000,
          actions: [
            {
              label: 'Move it',
              primary: true,
              onClick: async () => {
                const res = await api.post(`/logs/${event.entryId}/move`, { target_task_id: event.suggestedTaskId });
                if (!res.success) {
                  addToast(res.error ?? 'Could not move log entry', 'error');
                }
              },
            },
            {
              label: 'Switch view',
              onClick: () => setCurrentTask(event.suggestedTaskId),
            },
          ],
        });
      }),
      sseClient.subscribe('possible-duplicate', (d) => {
        const event = d as PossibleDuplicateEvent;
        const addToast = useToastStore.getState().addToast;
        addActionToast({
          type: 'info',
          message: `"${event.newTaskTitle}" sounds like "${event.existingTaskTitle}". Did you mean to use the existing one?`,
          duration: 12000,
          actions: [
            {
              label: 'Use existing',
              primary: true,
              onClick: async () => {
                const ok = await deleteTask(event.newTaskId);
                if (!ok) {
                  addToast('Could not delete the new task — keeping both', 'error');
                  return;
                }
                setCurrentTask(event.existingTaskId);
              },
            },
            {
              label: 'Keep both',
              onClick: () => { /* no-op */ },
            },
          ],
        });
      }),
      sseClient.subscribe('voice-command-result', (d) => {
        const event = d as { commandId: string; summary: string };
        useVoiceCommandStore.getState().handleCommandResult(event);
      }),
      sseClient.subscribe('voice-command-error', (d) => {
        const event = d as { commandId: string; message: string };
        useVoiceCommandStore.getState().handleCommandError(event);
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, [handleTaskCreated, handleTaskUpdated, handleTaskDeleted, handleGroupCreated, handleGroupUpdated, handleGroupDeleted]);

  return (
    <div className="h-dvh flex overflow-hidden overscroll-none">
      <div className={`${currentTaskId ? 'hidden md:flex' : 'flex'} w-full md:w-auto`}>
        <TaskList />
      </div>
      <div className={`${currentTaskId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0`}>
        <TaskDetail />
      </div>
      <VoiceCommandButton />
    </div>
  );
}
