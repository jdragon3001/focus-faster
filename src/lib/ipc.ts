import type { AppState, Task, SubStep, LogEntry, OverlayMode, Settings, Group, ReportData } from '../shared/types';

export const ipc = {
  // ─── State ────────────────────────────────────────────────────────

  getState(): Promise<AppState> {
    return window.electronAPI.getState();
  },

  onStateUpdate(callback: (state: AppState) => void): () => void {
    return window.electronAPI.onStateUpdate(callback);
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

  confirmDestructive(opts: {
    message: string;
    detail?: string;
    confirmLabel: string;
  }): Promise<boolean> {
    return window.electronAPI.confirmDestructive(opts);
  },

  getGroupDeleteImpact(id: string): Promise<{ tasks: number; logs: number }> {
    return window.electronAPI.getGroupDeleteImpact(id);
  },

  // Deleting a group destroys every task in it and their voice recordings, which
  // cannot be recreated. The dialog states the exact counts rather than a vague
  // warning, so the cost is visible before the click.
  async confirmDeleteGroup(groupId: string, groupName: string): Promise<boolean> {
    const { tasks, logs } = await window.electronAPI.getGroupDeleteImpact(groupId);

    const detail = tasks === 0
      ? 'This group is empty.'
      : `This permanently deletes ${tasks} task${tasks === 1 ? '' : 's'}` +
        (logs > 0 ? ` and ${logs} voice log entr${logs === 1 ? 'y' : 'ies'}` : '') +
        '. This cannot be undone.';

    return window.electronAPI.confirmDestructive({
      message: `Delete the group “${groupName}”?`,
      detail,
      confirmLabel: 'Delete Group',
    });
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
    updates: { title?: string; ended_at?: string | null; group_id?: string }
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

  // ─── Audio ────────────────────────────────────────────────────────

  submitAudio(taskId: string, audioBuffer: ArrayBuffer): Promise<{ transcript: string | null; logEntry: LogEntry | null; error?: string }> {
    return window.electronAPI.submitAudio(taskId, audioBuffer);
  },

  submitNewTaskAudio(audioBuffer: ArrayBuffer): Promise<{ task?: Task; substeps?: string[]; transcript?: string; error?: string }> {
    return window.electronAPI.submitNewTaskAudio(audioBuffer);
  },

  submitVoiceCommand(audioBuffer: ArrayBuffer, intent?: string): Promise<{ transcript?: string; result?: unknown; error?: string; cancelled?: boolean }> {
    return window.electronAPI.submitVoiceCommand(audioBuffer, intent);
  },

  confirmVoiceCommand(commandId: string, approvedIndices: number[]): Promise<{ operations?: Array<{ op: string; detail: string }>; summary?: string; error?: string }> {
    return window.electronAPI.confirmVoiceCommand(commandId, approvedIndices);
  },

  onVoiceCommandResult(
    callback: (data: { commandId: string; transcript: string; summary: string; operations: Array<{ op: string; detail: string }>; hasError: boolean; isWarning?: boolean }) => void,
  ): () => void {
    return window.electronAPI.onVoiceCommandResult(callback);
  },

  // ─── Log Entries ──────────────────────────────────────────────────

  saveLogEntry(taskId: string, transcript: string): Promise<LogEntry | null> {
    return window.electronAPI.saveLogEntry(taskId, transcript);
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

  onStopRecording(callback: () => void): () => void {
    return window.electronAPI.onStopRecording(callback);
  },

  onAutoRecord(callback: () => void): () => void {
    return window.electronAPI.onAutoRecord(callback);
  },

  onStartVoiceRecording(callback: () => void): () => void {
    return window.electronAPI.onStartVoiceRecording(callback);
  },

  onStopVoiceRecording(callback: () => void): () => void {
    return window.electronAPI.onStopVoiceRecording(callback);
  },

  onVoiceCommandState(callback: (state: { phase: string; transcript?: string; summary?: string; error?: string }) => void): () => void {
    return window.electronAPI.onVoiceCommandState(callback);
  },

  cancelVoiceCommand(): Promise<void> {
    return window.electronAPI.cancelVoiceCommand();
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

  setRecording(recording: boolean, isVoiceCommand?: boolean): Promise<void> {
    return window.electronAPI.setRecording(recording, isVoiceCommand);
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
