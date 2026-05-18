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
  created_at: string;
  ended_at: string | null;
}

export interface ReportTaskEntry {
  task: Task;
  group_name: string;
  log_entries: Array<{ text: string; created_at: string }>;
}

export interface ReportData {
  start_date: string;
  end_date: string;
  group_filter: string | null;
  tasks: ReportTaskEntry[];
  total_tasks: number;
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
  transcript: string;
  cleaned_text: string | null;
  created_at: string;
}

export type OverlayMode = 'hidden' | 'task' | 'new-task';

export type VoiceCommandPhase = 'idle' | 'recording' | 'transcribing' | 'analyzing' | 'done' | 'warning' | 'error';

export interface VoiceCommandPillState {
  phase: VoiceCommandPhase;
  duration?: number;
  transcript?: string;
  summary?: string;
  error?: string;
}

export type SyncMode = 'local' | 'synced';
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

export interface AuthUser {
  id: string;
  email: string;
}

export interface Settings {
  taskCompletionBehavior: 'completed' | 'delete';
  shortcuts: {
    voiceCommand: string;
    viewTask: string;
    mainWindow: string;
  };
  overlayDismiss: 'manual' | number;
  newTaskDismiss: number;
  hideMainOnOverlay: boolean;
  theme: 'light' | 'dark';
}

export interface AppState {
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
