export interface User {
  id: string;
  email: string;
  displayName: string | null;
}

export interface Group {
  id: string;
  user_id: string;
  name: string;
  color: string | null;
  order: number;
  is_default: boolean;
  created_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  group_id: string;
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

export interface Session {
  id: string;
  task_id: string;
  started_at: string;
  ended_at: string | null;
  last_heartbeat_at: string | null;
  summary: string | null;
}

export interface LogEntry {
  id: string;
  task_id: string;
  session_id: string;
  transcript: string;
  cleaned_text: string | null;
  created_at: string;
}

export interface PaginatedMeta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  meta?: PaginatedMeta;
}
