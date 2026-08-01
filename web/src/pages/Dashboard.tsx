import { useEffect, useState, useCallback, useRef } from 'react';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useSettingsStore } from '../stores/settings';
import { TaskList } from '../components/TaskList';
import { TaskDetail } from '../components/TaskDetail';
import { VoiceCommandButton } from '../components/VoiceCommandButton';
import { VoiceCommandProvider } from '../hooks/useVoiceCommand';

const MIN_SIDEBAR = 280;
const MAX_SIDEBAR = 600;
const DEFAULT_SIDEBAR = 380;

export function Dashboard() {
  const { fetchTasks, fetchGroups, subscribeRealtime } = useTasksStore();
  const fetchSettings = useSettingsStore((s) => s.fetchSettings);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR);
  const dragging = useRef(false);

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

  // Tracked so an unmount mid-drag (e.g. logout) still detaches the listeners,
  // which otherwise survive until some later mouseup anywhere on the page.
  const detachDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => detachDragRef.current?.(), []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMouseMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      const w = Math.min(MAX_SIDEBAR, Math.max(MIN_SIDEBAR, ev.clientX));
      setSidebarWidth(w);
    };

    const onMouseUp = () => {
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      detachDragRef.current = null;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    detachDragRef.current = onMouseUp;
  }, []);

  return (
    <VoiceCommandProvider>
    <div className="h-dvh flex overflow-hidden overscroll-none">
      <div
        className={`${selectedTaskId ? 'hidden md:flex' : 'flex'} w-full md:w-[var(--sidebar-w)] md:flex-shrink-0`}
        style={{ '--sidebar-w': `${sidebarWidth}px` } as React.CSSProperties}
      >
        <TaskList selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId} />
      </div>
      {/* Drag handle */}
      <div
        onMouseDown={handleMouseDown}
        className="hidden md:flex w-1 flex-shrink-0 cursor-col-resize hover:bg-accent-blue/20 active:bg-accent-blue/30 transition-colors"
      />
      <div className={`${selectedTaskId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0`}>
        <TaskDetail selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId} />
      </div>
      <VoiceCommandButton />
    </div>
    </VoiceCommandProvider>
  );
}
