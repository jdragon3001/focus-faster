import type { Database } from './database.types';

type Tables = Database['public']['Tables'];

export type Group = Tables['groups']['Row'];
export type GroupInsert = Tables['groups']['Insert'];
export type GroupUpdate = Tables['groups']['Update'];

export type Task = Tables['tasks']['Row'];
export type TaskInsert = Tables['tasks']['Insert'];
export type TaskUpdate = Tables['tasks']['Update'];

export type SubStep = Tables['substeps']['Row'];
export type SubStepInsert = Tables['substeps']['Insert'];
export type SubStepUpdate = Tables['substeps']['Update'];

export type Session = Tables['sessions']['Row'];
export type SessionInsert = Tables['sessions']['Insert'];
export type SessionUpdate = Tables['sessions']['Update'];

export type LogEntry = Tables['log_entries']['Row'];
export type LogEntryInsert = Tables['log_entries']['Insert'];
export type LogEntryUpdate = Tables['log_entries']['Update'];

export type UserSettings = Tables['user_settings']['Row'];

export interface User {
  id: string;
  email: string;
  displayName: string | null;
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

export interface PaginatedMeta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}
