import type { AppState, Task, SubStep, LogEntry, OverlayMode, Settings, Group, ReportData } from './types';

export interface ElectronAPI {
  // State
  getState(): Promise<AppState>;
  onStateUpdate(callback: (state: AppState) => void): () => void;
  setOverlayMode(mode: OverlayMode): Promise<void>;
  saveOverlayPosition(position: { x: number; y: number }): Promise<void>;

  // Groups
  getGroups(): Promise<Group[]>;
  createGroup(name: string, color?: string): Promise<Group>;
  updateGroup(id: string, updates: { name?: string; color?: string; order?: number }): Promise<Group | undefined>;
  deleteGroup(id: string): Promise<void>;
  setActiveGroup(groupId: string | null): Promise<void>;

  getGroupDeleteImpact(id: string): Promise<{ tasks: number; logs: number }>;

  // Native confirmation sheet. Resolves true only if the user confirms.
  confirmDestructive(opts: {
    message: string;
    detail?: string;
    confirmLabel: string;
  }): Promise<boolean>;

  // Tasks
  createTask(title: string, groupId?: string): Promise<Task | null>;
  updateTask(
    taskId: string,
    updates: { title?: string; ended_at?: string | null }
  ): Promise<Task | null>;
  getTasks(): Promise<Task[]>;
  deleteTask(taskId: string): Promise<void>;
  searchTasks(query: string): Promise<Task[]>;

  // Settings
  getSettings(): Promise<Settings>;
  updateSettings(partial: Partial<Settings>): Promise<Settings>;
  resetSettings(): Promise<Settings>;
  getShortcutStatus(): Promise<Record<string, boolean>>;

  // Substeps
  createSubstep(taskId: string, text: string): Promise<SubStep | null>;
  updateSubstep(
    substepId: string,
    updates: { text?: string; completed?: boolean; completed_at?: string | null }
  ): Promise<SubStep | null>;
  reorderSubstep(substepId: string, newOrder: number): Promise<void>;
  deleteSubstep(substepId: string): Promise<void>;
  getSubsteps(taskId: string): Promise<SubStep[]>;

  // Voice-driven mismatch / duplicate warnings
  onTaskMismatch(
    callback: (data: { entryId: string; currentTaskId: string; suggestedTaskId: string; suggestedTaskTitle: string; confidence: number }) => void,
  ): () => void;
  onPossibleDuplicate(
    callback: (data: { newTaskId: string; newTaskTitle: string; existingTaskId: string; existingTaskTitle: string; confidence: number }) => void,
  ): () => void;

  // Audio
  submitAudio(taskId: string, audioBuffer: ArrayBuffer): Promise<{ transcript: string; logEntry: LogEntry | null }>;
  submitNewTaskAudio(audioBuffer: ArrayBuffer): Promise<{ task?: Task; substeps?: string[]; transcript?: string; error?: string }>;
  submitVoiceCommand(audioBuffer: ArrayBuffer, intent?: string): Promise<{ transcript?: string; result?: unknown; error?: string; cancelled?: boolean }>;
  confirmVoiceCommand(commandId: string, approvedIndices: number[]): Promise<{ operations?: Array<{ op: string; detail: string }>; summary?: string; error?: string }>;

  // Voice command events
  onVoiceCommandResult(
    callback: (data: { commandId: string; transcript: string; summary: string; operations: Array<{ op: string; detail: string }>; hasError: boolean; isWarning?: boolean }) => void,
  ): () => void;

  // Log Entries
  saveLogEntry(taskId: string, transcript: string): Promise<LogEntry | null>;
  updateLogEntry(
    entryId: string,
    updates: { cleaned_text?: string; transcript?: string }
  ): Promise<LogEntry | null>;
  deleteLogEntry(entryId: string): Promise<void>;
  getLogEntries(taskId: string): Promise<LogEntry[]>;

  // Events (main -> renderer)
  onCompletionSuggestion(
    callback: (data: { substepId: string; substepText: string }) => void
  ): () => void;
  onStopRecording(callback: () => void): () => void;
  onAutoRecord(callback: () => void): () => void;
  onStartVoiceRecording(callback: () => void): () => void;
  onStopVoiceRecording(callback: () => void): () => void;
  onVoiceCommandState(
    callback: (state: { phase: string; transcript?: string; summary?: string; error?: string }) => void
  ): () => void;
  cancelVoiceCommand(): Promise<void>;
  onDataChanged(callback: (data: { type: string; taskId: string }) => void): () => void;
  onSettingsChanged(callback: (settings: unknown) => void): () => void;

  // Overlay
  showOverlay(mode: string): Promise<void>;
  showMainWindow(): Promise<void>;

  // Recording state
  setRecording(recording: boolean, isVoiceCommand?: boolean): Promise<void>;

  dismissPill(): Promise<void>;

  // Overlay resize
  resizeOverlay(height: number): Promise<void>;

  // Debug
  debugLog(message: string, data?: Record<string, unknown>): void;

  getApiKeys(): Promise<{ openaiApiKey: string; anthropicApiKey: string }>;
  saveApiKeys(keys: { openaiApiKey: string; anthropicApiKey: string }): Promise<void>;

  // Reports
  getReportData(startDate: string, endDate: string, groupId?: string | null): Promise<ReportData>;
  generateReportSummary(startDate: string, endDate: string, groupId?: string | null): Promise<string | null>;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

export {};
