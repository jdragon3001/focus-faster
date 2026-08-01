import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, OverlayMode, SyncMode, SyncStatus, AuthUser } from '../src/shared/types';

contextBridge.exposeInMainWorld('electronAPI', {
  // ─── State ────────────────────────────────────────────────────────

  getState: (): Promise<AppState> => ipcRenderer.invoke('get-state'),

  onStateUpdate: (callback: (state: AppState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state);
    ipcRenderer.on('state-update', listener);
    return () => {
      ipcRenderer.removeListener('state-update', listener);
    };
  },

  setOverlayMode: (mode: OverlayMode): Promise<void> =>
    ipcRenderer.invoke('set-overlay-mode', mode),

  saveOverlayPosition: (position: { x: number; y: number }): Promise<void> =>
    ipcRenderer.invoke('save-overlay-position', position),

  // ─── Groups ───────────────────────────────────────────────────────

  getGroups: (): Promise<unknown> => ipcRenderer.invoke('get-groups'),

  createGroup: (name: string, color?: string): Promise<unknown> =>
    ipcRenderer.invoke('create-group', name, color),

  updateGroup: (id: string, updates: Record<string, unknown>): Promise<unknown> =>
    ipcRenderer.invoke('update-group', id, updates),

  deleteGroup: (id: string): Promise<void> =>
    ipcRenderer.invoke('delete-group', id),

  getGroupDeleteImpact: (id: string): Promise<{ tasks: number; logs: number }> =>
    ipcRenderer.invoke('get-group-delete-impact', id),

  confirmDestructive: (opts: {
    message: string;
    detail?: string;
    confirmLabel: string;
  }): Promise<boolean> => ipcRenderer.invoke('confirm-destructive', opts),

  setActiveGroup: (groupId: string | null): Promise<void> =>
    ipcRenderer.invoke('set-active-group', groupId),

  // ─── Tasks ────────────────────────────────────────────────────────

  createTask: (title: string, groupId?: string): Promise<unknown> =>
    ipcRenderer.invoke('create-task', title, groupId),

  updateTask: (
    taskId: string,
    updates: { title?: string; ended_at?: string | null }
  ): Promise<unknown> => ipcRenderer.invoke('update-task', taskId, updates),

  getTasks: (): Promise<unknown> => ipcRenderer.invoke('get-tasks'),

  deleteTask: (taskId: string): Promise<void> =>
    ipcRenderer.invoke('delete-task', taskId),

  searchTasks: (query: string): Promise<unknown> =>
    ipcRenderer.invoke('search-tasks', query),

  // ─── Substeps ─────────────────────────────────────────────────────

  createSubstep: (taskId: string, text: string): Promise<unknown> =>
    ipcRenderer.invoke('create-substep', taskId, text),

  updateSubstep: (
    substepId: string,
    updates: { text?: string; completed?: boolean; completed_at?: string | null }
  ): Promise<unknown> => ipcRenderer.invoke('update-substep', substepId, updates),

  reorderSubstep: (substepId: string, newOrder: number): Promise<unknown> =>
    ipcRenderer.invoke('reorder-substep', substepId, newOrder),

  deleteSubstep: (substepId: string): Promise<unknown> =>
    ipcRenderer.invoke('delete-substep', substepId),

  getSubsteps: (taskId: string): Promise<unknown> =>
    ipcRenderer.invoke('get-substeps', taskId),

  onTaskMismatch: (
    callback: (d: { entryId: string; currentTaskId: string; suggestedTaskId: string; suggestedTaskTitle: string; confidence: number }) => void,
  ): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, d: Parameters<typeof callback>[0]) => callback(d);
    ipcRenderer.on('task-mismatch', listener);
    return () => { ipcRenderer.removeListener('task-mismatch', listener); };
  },

  onPossibleDuplicate: (
    callback: (d: { newTaskId: string; newTaskTitle: string; existingTaskId: string; existingTaskTitle: string; confidence: number }) => void,
  ): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, d: Parameters<typeof callback>[0]) => callback(d);
    ipcRenderer.on('possible-duplicate', listener);
    return () => { ipcRenderer.removeListener('possible-duplicate', listener); };
  },

  // ─── Audio ────────────────────────────────────────────────────────

  submitAudio: (taskId: string, audioBuffer: ArrayBuffer): Promise<{ transcript: string; logEntry: unknown }> =>
    ipcRenderer.invoke('submit-audio', taskId, audioBuffer),

  submitNewTaskAudio: (audioBuffer: ArrayBuffer): Promise<{ task?: unknown; substeps?: string[]; transcript?: string; error?: string }> =>
    ipcRenderer.invoke('submit-new-task-audio', audioBuffer),

  submitVoiceCommand: (audioBuffer: ArrayBuffer, intent?: string): Promise<{ transcript?: string; result?: unknown; error?: string }> =>
    ipcRenderer.invoke('submit-voice-command', audioBuffer, intent),

  confirmVoiceCommand: (commandId: string, approvedIndices: number[]): Promise<unknown> =>
    ipcRenderer.invoke('confirm-voice-command', commandId, approvedIndices),

  onVoiceCommandResult: (
    callback: (data: { commandId: string; transcript: string; summary: string; operations: Array<{ op: string; detail: string }>; hasError: boolean; isWarning?: boolean }) => void,
  ): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, d: Parameters<typeof callback>[0]) => callback(d);
    ipcRenderer.on('voice-command-result', listener);
    return () => { ipcRenderer.removeListener('voice-command-result', listener); };
  },

  // ─── Log Entries ──────────────────────────────────────────────────

  saveLogEntry: (taskId: string, transcript: string): Promise<unknown> =>
    ipcRenderer.invoke('save-log-entry', taskId, transcript),

  updateLogEntry: (
    entryId: string,
    updates: { cleaned_text?: string; transcript?: string }
  ): Promise<unknown> => ipcRenderer.invoke('update-log-entry', entryId, updates),

  deleteLogEntry: (entryId: string): Promise<void> =>
    ipcRenderer.invoke('delete-log-entry', entryId),

  getLogEntries: (taskId: string): Promise<unknown> =>
    ipcRenderer.invoke('get-log-entries', taskId),

  // ─── Settings ────────────────────────────────────────────────────

  getSettings: (): Promise<unknown> => ipcRenderer.invoke('get-settings'),

  updateSettings: (partial: Record<string, unknown>): Promise<unknown> =>
    ipcRenderer.invoke('update-settings', partial),

  resetSettings: (): Promise<unknown> =>
    ipcRenderer.invoke('reset-settings'),

  getShortcutStatus: (): Promise<Record<string, boolean>> =>
    ipcRenderer.invoke('get-shortcut-status'),

  getApiKeys: (): Promise<{ openaiApiKey: string; anthropicApiKey: string }> =>
    ipcRenderer.invoke('get-api-keys'),

  saveApiKeys: (keys: { openaiApiKey: string; anthropicApiKey: string }): Promise<void> =>
    ipcRenderer.invoke('save-api-keys', keys),

  // ─── Reports ──────────────────────────────────────────────────────

  getReportData: (startDate: string, endDate: string, groupId?: string | null): Promise<unknown> =>
    ipcRenderer.invoke('get-report-data', startDate, endDate, groupId),

  generateReportSummary: (startDate: string, endDate: string, groupId?: string | null): Promise<string | null> =>
    ipcRenderer.invoke('generate-report-summary', startDate, endDate, groupId),

  // ─── Events (main → renderer) ────────────────────────────────────

  onCompletionSuggestion: (
    callback: (data: { substepId: string; substepText: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { substepId: string; substepText: string }
    ) => callback(data);
    ipcRenderer.on('completion-suggestion', listener);
    return () => {
      ipcRenderer.removeListener('completion-suggestion', listener);
    };
  },

  onStopRecording: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('stop-recording', handler);
    return () => {
      ipcRenderer.removeListener('stop-recording', handler);
    };
  },

  onAutoRecord: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('auto-record', handler);
    return () => {
      ipcRenderer.removeListener('auto-record', handler);
    };
  },

  onStartVoiceRecording: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('start-voice-recording', handler);
    return () => { ipcRenderer.removeListener('start-voice-recording', handler); };
  },

  onStopVoiceRecording: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('stop-voice-recording', handler);
    return () => { ipcRenderer.removeListener('stop-voice-recording', handler); };
  },

  onVoiceCommandState: (
    callback: (state: { phase: string; transcript?: string; summary?: string; error?: string }) => void
  ): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: Parameters<typeof callback>[0]) => callback(state);
    ipcRenderer.on('voice-command-state', listener);
    return () => { ipcRenderer.removeListener('voice-command-state', listener); };
  },

  cancelVoiceCommand: (): Promise<void> => ipcRenderer.invoke('cancel-voice-command'),

  onDataChanged: (callback: (data: { type: string; taskId: string }) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { type: string; taskId: string }) => callback(data);
    ipcRenderer.on('data-changed', handler);
    return () => {
      ipcRenderer.removeListener('data-changed', handler);
    };
  },

  onSettingsChanged: (callback: (settings: unknown) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, settings: unknown) => callback(settings);
    ipcRenderer.on('settings-changed', listener);
    return () => { ipcRenderer.removeListener('settings-changed', listener); };
  },

  showOverlay: (mode: string): Promise<void> =>
    ipcRenderer.invoke('show-overlay', mode),

  showMainWindow: (): Promise<void> =>
    ipcRenderer.invoke('show-main-window'),

  setRecording: (recording: boolean, isVoiceCommand?: boolean): Promise<void> =>
    ipcRenderer.invoke('set-recording', recording, isVoiceCommand),

  dismissPill: (): Promise<void> => ipcRenderer.invoke('dismiss-pill'),

  resizeOverlay: (height: number): Promise<void> =>
    ipcRenderer.invoke('resize-overlay', height),

  debugLog: (message: string, data?: Record<string, unknown>): void => {
    ipcRenderer.send('debug-log', message, data);
  },

  // ─── Auth & Sync ──────────────────────────────────────────────────

  signInEmail: (
    email: string,
    password: string,
  ): Promise<{ user: AuthUser | null; error: string | null; hasLocalData: boolean }> =>
    ipcRenderer.invoke('sign-in-email', email, password),

  signUpEmail: (
    email: string,
    password: string,
  ): Promise<{ user: AuthUser | null; error: string | null; hasLocalData: boolean }> =>
    ipcRenderer.invoke('sign-up-email', email, password),

  /** Destroys local rows in favour of the signed-in account's cloud data. */
  discardLocalData: (): Promise<{ error: string | null }> =>
    ipcRenderer.invoke('discard-local-data'),

  signOut: (): Promise<void> =>
    ipcRenderer.invoke('sign-out'),

  getSyncStatus: (): Promise<{ mode: SyncMode; status: SyncStatus; user: AuthUser | null }> =>
    ipcRenderer.invoke('get-sync-status'),

  uploadLocalData: (): Promise<{ uploaded: number; error: string | null }> =>
    ipcRenderer.invoke('upload-local-data'),

  syncNow: (): Promise<void> =>
    ipcRenderer.invoke('sync-now'),
});
