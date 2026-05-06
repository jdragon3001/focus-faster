import type { AppState, Task, SubStep, LogEntry, Session, OverlayMode, Settings, Group, ReportData } from '../shared/types';

export const ipc = {
  // ─── State ────────────────────────────────────────────────────────

  getState(): Promise<AppState> {
    return window.electronAPI.getState();
  },

  onStateUpdate(callback: (state: AppState) => void): () => void {
    return window.electronAPI.onStateUpdate(callback);
  },

  setCurrentTask(taskId: string | null): Promise<void> {
    return window.electronAPI.setCurrentTask(taskId);
  },

  setOverlayMode(mode: OverlayMode): Promise<void> {
    return window.electronAPI.setOverlayMode(mode);
  },

  saveOverlayPosition(position: { x: number; y: number }): Promise<void> {
    return window.electronAPI.saveOverlayPosition(position);
  },

  // ─── Groups ───────────────────────────────────────────────────────

  getGroups(): Promise<Group[]> {
    return window.electronAPI.getGroups();
  },

  createGroup(name: string, color?: string): Promise<Group> {
    return window.electronAPI.createGroup(name, color);
  },

  updateGroup(id: string, updates: { name?: string; color?: string; order?: number }): Promise<Group | undefined> {
    return window.electronAPI.updateGroup(id, updates);
  },

  deleteGroup(id: string): Promise<void> {
    return window.electronAPI.deleteGroup(id);
  },

  setActiveGroup(groupId: string | null): Promise<void> {
    return window.electronAPI.setActiveGroup(groupId);
  },

  // ─── Tasks ────────────────────────────────────────────────────────

  createTask(title: string, groupId?: string): Promise<Task | null> {
    return window.electronAPI.createTask(title, groupId);
  },

  updateTask(
    taskId: string,
    updates: { title?: string; status?: 'active' | 'completed'; ended_at?: string | null; group_id?: string }
  ): Promise<Task | null> {
    return window.electronAPI.updateTask(taskId, updates);
  },

  getTasks(): Promise<Task[]> {
    return window.electronAPI.getTasks();
  },

  deleteTask(taskId: string): Promise<void> {
    return window.electronAPI.deleteTask(taskId);
  },

  searchTasks(query: string): Promise<Task[]> {
    return window.electronAPI.searchTasks(query);
  },

  getSettings(): Promise<Settings> {
    return window.electronAPI.getSettings();
  },

  updateSettings(partial: Partial<Settings>): Promise<Settings> {
    return window.electronAPI.updateSettings(partial);
  },

  resetSettings(): Promise<Settings> {
    return window.electronAPI.resetSettings();
  },

  getShortcutStatus(): Promise<Record<string, boolean>> {
    return window.electronAPI.getShortcutStatus();
  },

  getApiKeys(): Promise<{ openaiApiKey: string; anthropicApiKey: string }> {
    return window.electronAPI.getApiKeys();
  },

  saveApiKeys(keys: { openaiApiKey: string; anthropicApiKey: string }): Promise<void> {
    return window.electronAPI.saveApiKeys(keys);
  },

  // ─── Substeps ─────────────────────────────────────────────────────

  createSubstep(taskId: string, text: string): Promise<SubStep | null> {
    return window.electronAPI.createSubstep(taskId, text);
  },

  updateSubstep(
    substepId: string,
    updates: { text?: string; completed?: boolean; completed_at?: string | null }
  ): Promise<SubStep | null> {
    return window.electronAPI.updateSubstep(substepId, updates);
  },

  reorderSubstep(substepId: string, newOrder: number): Promise<void> {
    return window.electronAPI.reorderSubstep(substepId, newOrder);
  },

  deleteSubstep(substepId: string): Promise<void> {
    return window.electronAPI.deleteSubstep(substepId);
  },

  getSubsteps(taskId: string): Promise<SubStep[]> {
    return window.electronAPI.getSubsteps(taskId);
  },

  // ─── Sessions ─────────────────────────────────────────────────────

  startSession(taskId: string): Promise<Session | null> {
    return window.electronAPI.startSession(taskId);
  },

  endSession(sessionId: string): Promise<Session | null> {
    return window.electronAPI.endSession(sessionId);
  },

  getSessions(taskId: string): Promise<Session[]> {
    return window.electronAPI.getSessions(taskId);
  },

  sessionHeartbeat(sessionId: string): Promise<Session | null> {
    return window.electronAPI.sessionHeartbeat(sessionId);
  },

  // ─── Audio ────────────────────────────────────────────────────────

  submitAudio(audioBuffer: ArrayBuffer): Promise<{ transcript: string | null; logEntry: LogEntry | null; error?: string }> {
    return window.electronAPI.submitAudio(audioBuffer);
  },

  submitNewTaskAudio(audioBuffer: ArrayBuffer): Promise<{ task?: Task; substeps?: string[]; transcript?: string; error?: string }> {
    return window.electronAPI.submitNewTaskAudio(audioBuffer);
  },

  submitVoiceCommand(audioBuffer: ArrayBuffer, intent?: string): Promise<{ transcript?: string; result?: unknown; error?: string }> {
    return window.electronAPI.submitVoiceCommand(audioBuffer, intent);
  },

  confirmVoiceCommand(commandId: string, approvedIndices: number[]): Promise<{ operations?: Array<{ op: string; detail: string }>; summary?: string; error?: string }> {
    return window.electronAPI.confirmVoiceCommand(commandId, approvedIndices);
  },

  onVoiceCommandResult(
    callback: (data: { commandId: string; transcript: string; summary: string; operations: Array<{ op: string; detail: string }>; hasError: boolean }) => void,
  ): () => void {
    return window.electronAPI.onVoiceCommandResult(callback);
  },

  // ─── Log Entries ──────────────────────────────────────────────────

  saveLogEntry(taskId: string, sessionId: string, transcript: string): Promise<LogEntry | null> {
    return window.electronAPI.saveLogEntry(taskId, sessionId, transcript);
  },

  updateLogEntry(
    entryId: string,
    updates: { cleaned_text?: string; transcript?: string }
  ): Promise<LogEntry | null> {
    return window.electronAPI.updateLogEntry(entryId, updates);
  },

  deleteLogEntry(entryId: string): Promise<void> {
    return window.electronAPI.deleteLogEntry(entryId);
  },

  getLogEntries(taskId: string): Promise<LogEntry[]> {
    return window.electronAPI.getLogEntries(taskId);
  },

  // ─── Events ───────────────────────────────────────────────────────

  onCompletionSuggestion(
    callback: (data: { substepId: string; substepText: string }) => void
  ): () => void {
    return window.electronAPI.onCompletionSuggestion(callback);
  },

  onSubstepSuggestions(callback: (data: { taskId?: string; suggestions: string[] }) => void): () => void {
    return window.electronAPI.onSubstepSuggestions(callback);
  },

  onStopRecording(callback: () => void): () => void {
    return window.electronAPI.onStopRecording(callback);
  },

  onAutoRecord(callback: () => void): () => void {
    return window.electronAPI.onAutoRecord(callback);
  },

  onToggleVoiceCommand(callback: () => void): () => void {
    return window.electronAPI.onToggleVoiceCommand(callback);
  },

  onDataChanged(callback: (data: { type: string; taskId: string }) => void): () => void {
    return window.electronAPI.onDataChanged(callback);
  },

  onSettingsChanged(callback: (settings: Settings) => void): () => void {
    return window.electronAPI.onSettingsChanged(callback as (settings: unknown) => void);
  },

  showOverlay(mode: string): Promise<void> {
    return window.electronAPI.showOverlay(mode);
  },

  showMainWindow(): Promise<void> {
    return window.electronAPI.showMainWindow();
  },

  setRecording(recording: boolean): Promise<void> {
    return window.electronAPI.setRecording(recording);
  },

  resizeOverlay(height: number): Promise<void> {
    return window.electronAPI.resizeOverlay(height);
  },

  debugLog(message: string, data?: Record<string, unknown>): void {
    window.electronAPI.debugLog(message, data);
  },

  // ─── Reports ─────────────────────────────────────────────────────

  getReportData(startDate: string, endDate: string, groupId?: string | null): Promise<ReportData> {
    return window.electronAPI.getReportData(startDate, endDate, groupId);
  },

  generateReportSummary(startDate: string, endDate: string, groupId?: string | null): Promise<string | null> {
    return window.electronAPI.generateReportSummary(startDate, endDate, groupId);
  },

};
