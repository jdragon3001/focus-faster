import { useEffect } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { TaskList } from '../components/TaskList';
import { TaskDetail } from '../components/TaskDetail';
import { VoiceCommandButton } from '../components/VoiceCommandButton';

export function Dashboard() {
  const { fetchTasks, fetchGroups, subscribeRealtime } = useTasksStore();
  const currentTaskId = useTasksStore((s) => s.currentTaskId);
  const fetchSettings = useSettingsStore((s) => s.fetchSettings);

  useEffect(() => {
    fetchTasks();
    fetchGroups();
    fetchSettings();
  }, [fetchTasks, fetchGroups, fetchSettings]);

  useEffect(() => {
    const unsubscribe = subscribeRealtime();
    return unsubscribe;
  }, [subscribeRealtime]);

  useEffect(() => {
    if (!currentTaskId) return;
    const unsubscribe = useTaskDetailStore.getState().subscribeRealtime(currentTaskId);
    return unsubscribe;
  }, [currentTaskId]);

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
