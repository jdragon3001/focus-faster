import { useEffect, useState } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { TaskList } from '../components/TaskList';
import { TaskDetail } from '../components/TaskDetail';
import { VoiceCommandButton } from '../components/VoiceCommandButton';

export function Dashboard() {
  const { fetchTasks, fetchGroups, subscribeRealtime } = useTasksStore();
  const fetchSettings = useSettingsStore((s) => s.fetchSettings);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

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
    if (!selectedTaskId) return;
    const unsubscribe = useTaskDetailStore.getState().subscribeRealtime(selectedTaskId);
    return unsubscribe;
  }, [selectedTaskId]);

  return (
    <div className="h-dvh flex overflow-hidden overscroll-none">
      <div className={`${selectedTaskId ? 'hidden md:flex' : 'flex'} w-full md:w-auto`}>
        <TaskList selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId} />
      </div>
      <div className={`${selectedTaskId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0`}>
        <TaskDetail selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId} />
      </div>
      <VoiceCommandButton />
    </div>
  );
}
