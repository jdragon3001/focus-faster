export interface Group {
  id: string;
  name: string;
  color: string | null;
  order: number;
  is_default: boolean;
  created_at: string;
}

export interface Task {
  id: string;
  group_id: string | null;
  title: string;
  description: string | null;
  status: 'active' | 'completed';
  created_at: string;
  ended_at: string | null;
}

export interface ReportTaskEntry {
  task: Task;
  group_name: string;
  log_entries: Array<{ text: string; created_at: string }>;
  session_minutes: number;
}

export interface ReportData {
  start_date: string;
  end_date: string;
  group_filter: string | null;
  tasks: ReportTaskEntry[];
  total_tasks: number;
  total_session_minutes: number;
}

export interface SubStep {
  id: string;
  task_id: string;
  text: string;
  completed: boolean;
  completed_at: string | null;
  order: number;
  created_at: string;
}

export interface LogEntry {
  id: string;
  task_id: string;
  session_id: string;
  transcript: string;
  cleaned_text: string | null;
  created_at: string;
}

export interface Session {
  id: string;
  task_id: string;
  started_at: string;
  ended_at: string | null;
  last_heartbeat_at: string | null;
  summary: string | null;
}

export type OverlayMode = 'hidden' | 'task' | 'new-task';

export type SyncMode = 'local' | 'synced';
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

export interface AuthUser {
  id: string;
  email: string;
}

export interface Settings {
  taskCompletionBehavior: 'completed' | 'delete';
  shortcuts: {
    logUpdate: string;
    newTask: string;
    viewTask: string;
    mainWindow: string;
  };
  overlayDismiss: 'manual' | number; // 'manual' or seconds (e.g. 3, 5)
  newTaskDismiss: number; // seconds to show new task result before switching to task mode
  hideMainOnOverlay: boolean; // hide main window when overlay shortcuts are used
  theme: 'light' | 'dark';
}

export interface AppState {
  currentTaskId: string | null;
  activeSession: Session | null;
  tasks: Task[];
  groups: Group[];
  activeGroupId: string | null;
  overlayMode: OverlayMode;
  overlayPosition: { x: number; y: number };
  isRecording: boolean;
  isTranscribing: boolean;
  syncMode: SyncMode;
  syncStatus: SyncStatus;
  authUser: AuthUser | null;
}
