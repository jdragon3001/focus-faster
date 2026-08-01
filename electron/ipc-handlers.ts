import { ipcMain, BrowserWindow, dialog } from 'electron';
import { getState, updateState, broadcastState, setTasksFetcher, getSettings, updateSettings, resetSettings } from './state';
import type { Settings } from '../src/shared/types';
import * as db from './db';
import { analyzeTranscript, generatePeriodSummary, parseNewTaskTranscript, setAnthropicKey, isCancelIntent } from './claude';
import type { ReportData, ReportTaskEntry } from '../src/shared/types';
import { executeVoiceCommand, executeOperations, getPendingOps } from './voice-command';
import { loadApiKeys, saveApiKeys } from './keys';
import type { ApiKeys } from './keys';
import type { OverlayMode } from '../src/shared/types';
import OpenAI from 'openai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';
import {
  getSyncMode, setSyncMode, initSupabaseClient,
  startEmailAuth, startEmailSignUp, startOAuthFlow, signOut as syncSignOut,
  getAuthUser, uploadExistingData, pullAll, processQueue,
  subscribeToChanges, unsubscribe as unsubscribeRealtime,
} from './sync';
import { pushChange } from './sync/push';
import { getSupabaseClient } from './sync/supabase-client';

function broadcastDataChanged(type: string, taskId: string): void {
  BrowserWindow.getAllWindows().forEach(win => {
    try {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('data-changed', { type, taskId });
      }
    } catch {
      // Window or webContents destroyed mid-iteration — safe to ignore
    }
  });
}

function broadcastSettings(settings: Settings): void {
  BrowserWindow.getAllWindows().forEach(win => {
    try {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('settings-changed', settings);
      }
    } catch {
      // Window or webContents destroyed mid-iteration — safe to ignore
    }
  });
}

let openaiClient: OpenAI | null = null;
let currentOpenAIKey = '';
let currentAnthropicKeyForVoice = '';

function applyStoredKeys(): void {
  const keys = loadApiKeys();
  if (keys.openaiApiKey) {
    currentOpenAIKey = keys.openaiApiKey;
    openaiClient = null;
  }
  if (keys.anthropicApiKey) {
    currentAnthropicKeyForVoice = keys.anthropicApiKey;
    setAnthropicKey(keys.anthropicApiKey);
  }
}

function getOpenAI(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: currentOpenAIKey || process.env.OPENAI_API_KEY });
  }
  return openaiClient;
}

let reregisterShortcuts: (() => Record<string, boolean>) | null = null;
let lastShortcutStatus: Record<string, boolean> = {};
let clearDismissTimer: (() => void) | null = null;
let setBlurSuppression: ((untilMs: number) => void) | null = null;
let hideOverlayFn: (() => void) | null = null;
let pillController: { show: () => void; hide: () => void; sendState: (state: { phase: string; transcript?: string; summary?: string; error?: string }) => void; setActive: (active: boolean) => void } | null = null;

// ─── Voice Command State Machine (single source of truth) ──────────
let vcState: { phase: string; transcript?: string; summary?: string; error?: string } = { phase: 'idle' };
let vcDismissTimer: ReturnType<typeof setTimeout> | null = null;

function broadcastVoiceCommandState(): void {
  BrowserWindow.getAllWindows().forEach(win => {
    try {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('voice-command-state', vcState);
      }
    } catch { /* destroyed */ }
  });
}

export function setVcPhase(newState: typeof vcState): void {
  vcState = newState;
  broadcastVoiceCommandState();

  if (pillController) {
    pillController.sendState(vcState);
    if (vcState.phase === 'idle') {
      pillController.hide();
      pillController.setActive(false);
    } else {
      pillController.show();
    }
  }

  if (vcDismissTimer) { clearTimeout(vcDismissTimer); vcDismissTimer = null; }
  if (vcState.phase === 'done' || vcState.phase === 'warning' || vcState.phase === 'error') {
    vcDismissTimer = setTimeout(() => {
      setVcPhase({ phase: 'idle' });
    }, 4000);
  }
}

export function getVcPhase(): string {
  return vcState.phase;
}

export function setShortcutRegistrar(fn: () => Record<string, boolean>): void {
  reregisterShortcuts = fn;
}

export function setDismissTimerClearer(fn: () => void): void {
  clearDismissTimer = fn;
}

export function setBlurSuppressionSetter(fn: (untilMs: number) => void): void {
  setBlurSuppression = fn;
}

export function setOverlayHider(fn: () => void): void {
  hideOverlayFn = fn;
}

export function setPillController(fns: { show: () => void; hide: () => void; sendState: (state: { phase: string; transcript?: string; summary?: string; error?: string }) => void; setActive: (active: boolean) => void }): void {
  pillController = fns;
}

export function registerIpcHandlers(): void {
  // Load stored API keys on startup
  applyStoredKeys();

  // Wire up task fetcher so getState() always includes fresh DB tasks.
  // Receives raw state as an argument — must NOT call getState() here or
  // we'd re-enter the fetcher and blow the stack.
  setTasksFetcher((s) => db.getAllTasks(s.activeGroupId));

  // Initialize groups in state
  updateState({ groups: db.getAllGroups() });

  // ─── State ────────────────────────────────────────────────────────

  ipcMain.handle('get-state', () => {
    return getState();
  });

  ipcMain.handle('set-overlay-mode', (_event, mode: OverlayMode) => {
    updateState({ overlayMode: mode });
    // When the renderer explicitly hides the overlay, physically hide the window too.
    // This ensures the main window is restored (hideOverlay handles that).
    if (mode === 'hidden') {
      if (hideOverlayFn) hideOverlayFn();
      if (setBlurSuppression) setBlurSuppression(0);
    }
  });

  ipcMain.handle('save-overlay-position', (_event, position: { x: number; y: number }) => {
    updateState({ overlayPosition: position });
  });

  ipcMain.handle('set-recording', (_event, recording: boolean, isVoiceCommand?: boolean) => {
    updateState({ isRecording: recording });
    if (!recording && setBlurSuppression) {
      setBlurSuppression(Date.now() + 30000);
    }
    if (recording && clearDismissTimer) {
      clearDismissTimer();
    }
    if (isVoiceCommand && recording) {
      setVcPhase({ phase: 'recording' });
    }
  });

  ipcMain.handle('cancel-voice-command', () => {
    setVcPhase({ phase: 'idle' });
  });

  // ─── Groups ───────────────────────────────────────────────────────

  ipcMain.handle('get-groups', () => {
    return db.getAllGroups();
  });

  ipcMain.handle('create-group', (_event, name: string, color?: string) => {
    const group = db.createGroup(name, color);
    updateState({ groups: db.getAllGroups() });
    if (getSyncMode() === 'synced') {
      const row = db.getAllGroups().find((g) => g.id === group.id);
      if (row) pushChange('groups', group.id, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
    }
    return group;
  });

  ipcMain.handle('update-group', (_event, id: string, updates: { name?: string; color?: string; order?: number }) => {
    const group = db.updateGroup(id, updates);
    updateState({ groups: db.getAllGroups() });
    if (getSyncMode() === 'synced') {
      const row = db.getAllGroups().find((g) => g.id === id);
      if (row) pushChange('groups', id, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
    }
    return group;
  });

  // Native sheet rather than a React modal: macOS-correct look, keyboard and
  // VoiceOver handling for free, and it works identically from the overlay
  // window where an in-page modal would be clipped by the frameless bounds.
  ipcMain.handle('confirm-destructive', async (
    event,
    opts: { message: string; detail?: string; confirmLabel: string },
  ) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.MessageBoxOptions = {
      type: 'warning',
      buttons: [opts.confirmLabel, 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: opts.message,
      detail: opts.detail,
    };
    const { response } = window
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options);
    return response === 0;
  });

  ipcMain.handle('delete-group', (_event, id: string) => {
    const group = db.getAllGroups().find((g) => g.id === id);
    if (!group || group.is_default) return;

    // Capture the ids before the delete so the correct rows can be pushed as
    // deletions upstream; afterwards they no longer exist to enumerate.
    const doomedTaskIds = db.getAllTasks(id).map((t) => t.id);
    db.deleteGroup(id);

    if (getSyncMode() === 'synced') {
      // Only the group delete has to be pushed: the server FK on tasks.group_id
      // is ON DELETE CASCADE, so Postgres removes the tasks, sub-steps and log
      // entries itself. The task deletes are pushed anyway so a client that
      // already pulled them converges even if the cascade races the realtime
      // feed; deleting an already-deleted row is a no-op.
      for (const taskId of doomedTaskIds) {
        pushChange('tasks', taskId, 'delete').catch(() => {});
      }
      pushChange('groups', id, 'delete').catch(() => {});
    }

    const state = getState();
    const nextActiveGroupId = state.activeGroupId === id ? null : state.activeGroupId;
    updateState({
      groups: db.getAllGroups(),
      activeGroupId: nextActiveGroupId,
      tasks: db.getAllTasks(nextActiveGroupId),
    });
  });

  ipcMain.handle('get-group-delete-impact', (_event, id: string) => {
    return db.getGroupDeleteImpact(id);
  });

  ipcMain.handle('set-active-group', (_event, groupId: string | null) => {
    updateState({ activeGroupId: groupId });
  });

  // ─── Tasks ────────────────────────────────────────────────────────

  ipcMain.handle('create-task', (_event, title: string, groupId?: string) => {
    if (!title || !title.trim()) return null;
    const state = getState();
    const gId = groupId ?? state.activeGroupId ?? undefined;
    const task = db.createTask(title.trim(), gId);
    if (getSyncMode() === 'synced') {
      const row = db.getTask(task.id);
      if (row) pushChange('tasks', task.id, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
    }
    updateState({ tasks: db.getAllTasks(state.activeGroupId) });
    return task;
  });

  ipcMain.handle('update-task', (_event, taskId: string, updates: { title?: string; ended_at?: string | null; group_id?: string }) => {
    const task = db.updateTask(taskId, updates);
    if (getSyncMode() === 'synced') {
      const row = db.getTask(taskId);
      if (row) pushChange('tasks', taskId, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
    }
    const st = getState();
    updateState({ tasks: db.getAllTasks(st.activeGroupId) });
    return task;
  });

  ipcMain.handle('delete-task', (_event, taskId: string) => {
    const st = getState();
    if (getSyncMode() === 'synced') {
      pushChange('tasks', taskId, 'delete').catch(() => {});
    }
    db.deleteTask(taskId);
    updateState({ tasks: db.getAllTasks(st.activeGroupId) });
  });

  ipcMain.handle('search-tasks', (_event, query: string) => {
    return db.searchTasks(query);
  });

  ipcMain.handle('get-tasks', (_event, groupId?: string | null) => {
    return db.getAllTasks(groupId);
  });

  // ─── Substeps ─────────────────────────────────────────────────────

  ipcMain.handle('create-substep', (_event, taskId: string, text: string, order?: number) => {
    const substep = db.createSubstep(taskId, text, order);
    if (getSyncMode() === 'synced') {
      const row = db.getSubsteps(taskId).find(s => s.id === substep.id);
      if (row) pushChange('substeps', substep.id, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
    }
    broadcastDataChanged('substeps', taskId);
    return substep;
  });

  ipcMain.handle('update-substep', (_event, substepId: string, updates: { text?: string; completed?: boolean; completed_at?: string | null }) => {
    const substep = db.updateSubstep(substepId, updates);
    if (substep) {
      if (getSyncMode() === 'synced') {
        const row = db.getSubsteps(substep.task_id).find(s => s.id === substepId);
        if (row) pushChange('substeps', substepId, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
      }
      broadcastDataChanged('substeps', substep.task_id);
    }
    return substep;
  });

  ipcMain.handle('reorder-substep', (_event, substepId: string, newOrder: number) => {
    const substep = db.reorderSubstep(substepId, newOrder);
    if (substep) {
      if (getSyncMode() === 'synced') {
        const row = db.getSubsteps(substep.task_id).find(s => s.id === substepId);
        if (row) pushChange('substeps', substepId, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
      }
      broadcastDataChanged('substeps', substep.task_id);
    }
    return substep;
  });

  ipcMain.handle('delete-substep', (_event, substepId: string) => {
    if (getSyncMode() === 'synced') {
      pushChange('substeps', substepId, 'delete').catch(() => {});
    }
    db.deleteSubstep(substepId);
  });

  ipcMain.handle('get-substeps', (_event, taskId: string) => {
    return db.getSubsteps(taskId);
  });

  // ─── Audio ────────────────────────────────────────────────────────

  ipcMain.handle('submit-audio', async (_event, taskId: string, audioBuffer: ArrayBuffer) => {
    if (!taskId) {
      return { transcript: null, logEntry: null, error: 'No task selected. Pick a task to log to.' };
    }

    // Check for API key early
    if (!currentOpenAIKey && !process.env.OPENAI_API_KEY) {
      return { transcript: null, logEntry: null, error: 'Add your OpenAI API key in Settings to enable voice transcription.' };
    }

    // 3. Set transcribing state
    updateState({ isTranscribing: true });

    const tempFilePath = path.join(os.tmpdir(), `focus-audio-${randomUUID()}.webm`);

    try {
      // 4. Write audio buffer to a temp file
      const buffer = Buffer.from(audioBuffer);

      // Reject tiny buffers (< 1KB is almost certainly silence/empty)
      if (buffer.length < 1024) {
        return { transcript: null, logEntry: null, error: 'Recording was too short. Try again.' };
      }

      fs.writeFileSync(tempFilePath, buffer);

      // 5. Call OpenAI Whisper API
      const openai = getOpenAI();
      const transcription = await openai.audio.transcriptions.create({
        model: 'whisper-1',
        file: fs.createReadStream(tempFilePath),
      });

      // Check for empty transcription
      if (!transcription.text || transcription.text.trim().length < 3) {
        return { transcript: null, logEntry: null, error: 'No speech detected. Try again.' };
      }

      if (isCancelIntent(transcription.text)) {
        return { transcript: null, logEntry: null, cancelled: true };
      }

      const logEntry = db.createLogEntry(taskId, transcription.text);
      if (getSyncMode() === 'synced') {
        pushChange('log_entries', logEntry.id, 'upsert', logEntry as unknown as Record<string, unknown>).catch(() => {});
      }
      broadcastDataChanged('log-entries', taskId);

      // 7. Fire Claude analysis asynchronously (don't block the response)
      const substeps = db.getSubsteps(taskId);
      const recentLogs = db.getLogEntries(taskId).slice(-5);
      const currentTask = db.getTask(taskId);

      // Candidate active tasks for wrong-task detection
      const candidateTasks = db.getAllTasks(null)
        .filter(t => !t.ended_at && t.id !== taskId)
        .slice(0, 20)
        .map(t => ({ id: t.id, title: t.title }));

      analyzeTranscript({
        taskId,
        taskTitle: currentTask?.title || '',
        substeps: substeps.map(s => ({ id: s.id, text: s.text, completed: s.completed })),
        recentLogs: recentLogs.map(l => ({ text: l.cleaned_text || l.transcript, created_at: l.created_at })),
        candidateTasks,
        rawTranscript: transcription.text,
      }).then(analysis => {
        if (!analysis) return;

        if (analysis.discard) {
          if (getSyncMode() === 'synced') {
            pushChange('log_entries', logEntry.id, 'delete').catch(() => {});
          }
          db.deleteLogEntry(logEntry.id);
          broadcastDataChanged('log-entries', taskId);
          return;
        }

        // Update cleaned text
        const updatedEntry = db.updateLogEntry(logEntry.id, { cleaned_text: analysis.cleaned_text });
        if (getSyncMode() === 'synced' && updatedEntry) {
          pushChange('log_entries', logEntry.id, 'upsert', updatedEntry as unknown as Record<string, unknown>).catch(() => {});
        }
        broadcastDataChanged('log-entries', taskId);

        // Wrong-task detection → push event to renderers
        if (
          !analysis.task_match.fits_current_task &&
          analysis.task_match.confidence >= 0.6 &&
          analysis.task_match.suggested_task_id
        ) {
          const suggested = candidateTasks.find(t => t.id === analysis.task_match.suggested_task_id);
          if (suggested) {
            BrowserWindow.getAllWindows().forEach(win => {
              try {
                if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                  win.webContents.send('task-mismatch', {
                    entryId: logEntry.id,
                    currentTaskId: taskId,
                    suggestedTaskId: suggested.id,
                    suggestedTaskTitle: suggested.title,
                    confidence: analysis.task_match.confidence,
                  });
                }
              } catch { /* destroyed */ }
            });
          }
        }

        // Handle substep completions based on confidence
        if (analysis.completed_substeps.length > 0) {
          let anyAutoCompleted = false;
          for (const { id: substepId, confidence } of analysis.completed_substeps) {
            const substep = substeps.find(s => s.id === substepId);
            if (!substep || substep.completed) continue;

            if (confidence >= 0.85) {
              db.updateSubstep(substepId, {
                completed: true,
                completed_at: new Date().toISOString(),
              });
              if (getSyncMode() === 'synced') {
                const subRow = db.getSubsteps(taskId).find(s => s.id === substepId);
                if (subRow) pushChange('substeps', substepId, 'upsert', subRow as unknown as Record<string, unknown>).catch(() => {});
              }
              anyAutoCompleted = true;
            } else {
              BrowserWindow.getAllWindows().forEach(win => {
                try {
                  if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                    win.webContents.send('completion-suggestion', {
                      substepId: substep.id,
                      substepText: substep.text,
                    });
                  }
                } catch { /* destroyed */ }
              });
            }
          }
          if (anyAutoCompleted) {
            broadcastDataChanged('substeps', taskId);
          }
        }

        // Auto-insert new done items as completed substeps
        let anyCreated = false;
        for (const title of analysis.new_done_items) {
          const substep = db.createSubstep(taskId, title);
          db.updateSubstep(substep.id, { completed: true, completed_at: new Date().toISOString() });
          if (getSyncMode() === 'synced') {
            const subRow = db.getSubsteps(taskId).find(s => s.id === substep.id);
            if (subRow) pushChange('substeps', substep.id, 'upsert', subRow as unknown as Record<string, unknown>).catch(() => {});
          }
          anyCreated = true;
        }
        // Auto-insert new todo items as pending substeps
        for (const title of analysis.new_todo_items) {
          const substep = db.createSubstep(taskId, title);
          if (getSyncMode() === 'synced') {
            const subRow = db.getSubsteps(taskId).find(s => s.id === substep.id);
            if (subRow) pushChange('substeps', substep.id, 'upsert', subRow as unknown as Record<string, unknown>).catch(() => {});
          }
          anyCreated = true;
        }
        if (anyCreated) {
          broadcastDataChanged('substeps', taskId);
        }

        // Broadcast updated state so cleaned_text shows in UI
        broadcastState();
      }).catch(err => {
        console.error('[claude] Background analysis failed:', err);
      });

      // 8. Return result immediately (Claude runs in background)
      return { transcript: transcription.text, logEntry };
    } catch (error) {
      console.error('[whisper] Transcription failed:', error);
      const message = error instanceof Error && error.message.includes('401')
        ? 'Invalid OpenAI API key. Check your .env file.'
        : error instanceof Error && error.message.includes('fetch')
        ? 'Network error. Check your internet connection.'
        : 'Transcription failed. Please try again.';
      return { transcript: null, logEntry: null, error: message };
    } finally {
      // Always clean up temp file and reset transcribing state
      updateState({ isTranscribing: false });
      try {
        if (fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
  });

  // ─── New Task from Voice ─────────────────────────────────────────

  ipcMain.handle('submit-new-task-audio', async (_event, audioBuffer: ArrayBuffer) => {
    if (!currentOpenAIKey && !process.env.OPENAI_API_KEY) {
      return { error: 'Add your OpenAI API key in Settings to enable voice transcription.' };
    }

    updateState({ isTranscribing: true });
    const tempFilePath = path.join(os.tmpdir(), `focus-audio-${randomUUID()}.webm`);

    try {
      const buffer = Buffer.from(audioBuffer);

      if (buffer.length < 1024) {
        return { error: 'Recording was too short. Please describe your task and try again.' };
      }

      fs.writeFileSync(tempFilePath, buffer);

      const openai = getOpenAI();
      const transcription = await openai.audio.transcriptions.create({
        model: 'whisper-1',
        file: fs.createReadStream(tempFilePath),
      });

      if (!transcription.text || transcription.text.trim().length < 3) {
        return { error: 'No speech detected. Please describe your task and try again.' };
      }

      if (isCancelIntent(transcription.text)) {
        return { cancelled: true };
      }

      // Parse with Claude — extract title, substeps, and detect possible duplicate
      const existingTasks = db.getAllTasks(null)
        .filter(t => !t.ended_at)
        .slice(0, 20)
        .map(t => ({ id: t.id, title: t.title }));

      const parsed = await parseNewTaskTranscript(transcription.text, existingTasks);

      if (!parsed) {
        const fallbackTitle = transcription.text.trim().slice(0, 80);
        if (!fallbackTitle) {
          return { error: 'Could not determine a task name. Please try again.' };
        }
        const st = getState();
        const task = db.createTask(fallbackTitle, st.activeGroupId ?? undefined);
        if (getSyncMode() === 'synced') {
          const row = db.getTask(task.id);
          if (row) pushChange('tasks', task.id, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
        }
        updateState({ tasks: db.getAllTasks(st.activeGroupId) });
        return { task, substeps: [], transcript: transcription.text };
      }

      if (parsed.discard) {
        return { error: 'Couldn\'t make out a task from that recording. Try again?' };
      }

      const title = parsed.title.trim();
      if (!title) {
        return { error: 'Could not determine a task name. Please try again.' };
      }
      const st2 = getState();
      const task = db.createTask(title, st2.activeGroupId ?? undefined);
      if (getSyncMode() === 'synced') {
        const row = db.getTask(task.id);
        if (row) pushChange('tasks', task.id, 'upsert', row as unknown as Record<string, unknown>).catch(() => {});
      }

      for (const stepText of parsed.substeps) {
        const substep = db.createSubstep(task.id, stepText);
        if (getSyncMode() === 'synced') {
          const subRow = db.getSubsteps(task.id).find(s => s.id === substep.id);
          if (subRow) pushChange('substeps', substep.id, 'upsert', subRow as unknown as Record<string, unknown>).catch(() => {});
        }
      }
      if (parsed.substeps.length > 0) {
        broadcastDataChanged('substeps', task.id);
      }

      updateState({ tasks: db.getAllTasks(st2.activeGroupId) });

      // Surface a possible-duplicate warning to renderers.
      const duplicate = parsed.possible_duplicate_of;
      if (duplicate && duplicate.confidence >= 0.6) {
        const existing = existingTasks.find(t => t.id === duplicate.id);
        if (existing) {
          BrowserWindow.getAllWindows().forEach(win => {
            try {
              if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                win.webContents.send('possible-duplicate', {
                  newTaskId: task.id,
                  newTaskTitle: task.title,
                  existingTaskId: existing.id,
                  existingTaskTitle: existing.title,
                  confidence: duplicate.confidence,
                });
              }
            } catch { /* destroyed */ }
          });
        }
      }

      return { task, substeps: parsed.substeps, transcript: transcription.text };
    } catch (error) {
      console.error('[new-task] Failed:', error);
      const message = error instanceof Error && error.message.includes('401')
        ? 'Invalid OpenAI API key. Check your .env file.'
        : error instanceof Error && error.message.includes('fetch')
        ? 'Network error. Check your internet connection.'
        : 'Failed to create task from voice. Please try again.';
      return { error: message };
    } finally {
      updateState({ isTranscribing: false });
      try {
        if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      } catch { /* ignore */ }
    }
  });

  // ─── Voice Command ────────────────────────────────────────────────

  ipcMain.handle('submit-voice-command', async (_event, audioBuffer: ArrayBuffer, intent?: string) => {
    if (!currentOpenAIKey && !process.env.OPENAI_API_KEY) {
      setVcPhase({ phase: 'error', error: 'Add your OpenAI API key in Settings to enable voice.' });
      return;
    }
    const anthropicKey = currentAnthropicKeyForVoice || process.env.ANTHROPIC_API_KEY || '';
    if (!anthropicKey) {
      setVcPhase({ phase: 'error', error: 'Add your Anthropic API key in Settings to enable voice commands.' });
      return;
    }

    const tempFilePath = path.join(os.tmpdir(), `focus-audio-${randomUUID()}.webm`);

    try {
      const buffer = Buffer.from(audioBuffer);
      if (buffer.length < 1024) {
        setVcPhase({ phase: 'error', error: 'Recording was too short. Try again.' });
        return;
      }

      setVcPhase({ phase: 'transcribing' });

      fs.writeFileSync(tempFilePath, buffer);
      const openai = getOpenAI();
      const transcription = await openai.audio.transcriptions.create({
        model: 'whisper-1',
        file: fs.createReadStream(tempFilePath),
      });

      if (!transcription.text || transcription.text.trim().length < 3) {
        setVcPhase({ phase: 'error', error: 'No speech detected. Try again.' });
        return;
      }

      if (isCancelIntent(transcription.text)) {
        setVcPhase({ phase: 'idle' });
        return;
      }

      const transcript = transcription.text;
      setVcPhase({ phase: 'analyzing', transcript });

      const state = getState();
      const result = await executeVoiceCommand(anthropicKey, {
        transcript,
        focusedTaskId: null,
        focusedGroupId: state.activeGroupId,
        intent: (intent === 'create_task' ? 'create_task' : intent === 'log_update' ? 'log_update' : 'general'),
      });

      const hasAmbiguous = result.operations.some((op) => op.op === 'ambiguous');
      const realOps = result.operations.filter((op) => op.op !== 'ambiguous');
      const isWarning = hasAmbiguous && realOps.length === 0;

      // Refresh state after mutations
      const st = getState();
      updateState({ tasks: db.getAllTasks(st.activeGroupId), groups: db.getAllGroups() });

      broadcastDataChanged('tasks', '');
      broadcastDataChanged('groups', '');
      broadcastDataChanged('log-entries', '');
      broadcastDataChanged('substeps', '');

      if (isWarning) {
        const ambiguousOp = result.operations.find((op) => op.op === 'ambiguous');
        setVcPhase({ phase: 'warning', transcript, summary: ambiguousOp?.detail ?? result.summary ?? 'Could not understand command' });
      } else {
        setVcPhase({ phase: 'done', transcript, summary: result.summary });
      }
    } catch (error) {
      console.error('[voice-command] Failed:', error);
      const message = error instanceof Error && error.message.includes('401')
        ? 'Invalid API key. Check your Settings.'
        : error instanceof Error && error.message.includes('fetch')
        ? 'Network error. Check your internet connection.'
        : 'Voice command failed. Please try again.';
      setVcPhase({ phase: 'error', error: message });
    } finally {
      updateState({ isTranscribing: false });
      try {
        if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      } catch { /* ignore */ }
    }
  });

  // ─── Confirm Voice Command ─────────────────────────────────────────

  ipcMain.handle('confirm-voice-command', (_event, commandId: string, approvedIndices: number[]) => {
    const pendingOps = getPendingOps(commandId);
    if (!pendingOps) {
      return { error: 'Command expired or not found.' };
    }

    const approved = approvedIndices
      .filter(i => i >= 0 && i < pendingOps.length)
      .map(i => pendingOps[i]);

    if (approved.length === 0) {
      return { operations: [], summary: 'No operations confirmed.' };
    }

    const snapshot = { tasks: [], groups: db.getAllGroups().map(g => ({ id: g.id, name: g.name, is_default: g.is_default })) };
    const st = getState();
    const executedOps = executeOperations(approved, snapshot, st.activeGroupId);

    updateState({ tasks: db.getAllTasks(st.activeGroupId), groups: db.getAllGroups() });
    broadcastDataChanged('tasks', '');
    broadcastDataChanged('groups', '');

    return { operations: executedOps, summary: `Confirmed ${executedOps.length} action${executedOps.length !== 1 ? 's' : ''}.` };
  });

  // ─── Log Entries ──────────────────────────────────────────────────

  ipcMain.handle('save-log-entry', (_event, taskId: string, transcript: string) => {
    const entry = db.createLogEntry(taskId, transcript);
    if (getSyncMode() === 'synced') {
      pushChange('log_entries', entry.id, 'upsert', entry as unknown as Record<string, unknown>).catch(() => {});
    }
    broadcastDataChanged('log-entries', taskId);
    return entry;
  });

  ipcMain.handle('update-log-entry', (_event, entryId: string, updates: { cleaned_text?: string; transcript?: string }) => {
    const entry = db.updateLogEntry(entryId, updates);
    if (entry) {
      if (getSyncMode() === 'synced') {
        pushChange('log_entries', entryId, 'upsert', entry as unknown as Record<string, unknown>).catch(() => {});
      }
      broadcastDataChanged('log-entries', entry.task_id);
    }
    return entry;
  });

  ipcMain.handle('delete-log-entry', (_event, entryId: string) => {
    if (getSyncMode() === 'synced') {
      pushChange('log_entries', entryId, 'delete').catch(() => {});
    }
    const taskId = db.deleteLogEntry(entryId);
    if (taskId) broadcastDataChanged('log-entries', taskId);
  });

  ipcMain.handle('get-log-entries', (_event, taskId: string) => {
    return db.getLogEntries(taskId);
  });

  // ─── Settings ──────────────────────────────────────────────────────

  ipcMain.handle('get-settings', () => {
    return getSettings();
  });

  ipcMain.handle('update-settings', (_event, partial: Partial<Settings>) => {
    // Duplicate shortcut detection
    if (partial.shortcuts) {
      const currentSettings = getSettings();
      const mergedShortcuts = { ...currentSettings.shortcuts, ...partial.shortcuts };
      const values = Object.values(mergedShortcuts);
      const seen = new Set<string>();
      for (const v of values) {
        if (seen.has(v)) {
          return { error: `Duplicate shortcut detected: ${v}` };
        }
        seen.add(v);
      }
    }

    const updated = updateSettings(partial);
    if (partial.shortcuts && reregisterShortcuts) {
      lastShortcutStatus = reregisterShortcuts();
    }
    broadcastState();
    broadcastSettings(updated);
    return updated;
  });

  ipcMain.handle('get-shortcut-status', () => {
    return lastShortcutStatus;
  });

  ipcMain.handle('reset-settings', () => {
    const updated = resetSettings();
    if (reregisterShortcuts) {
      lastShortcutStatus = reregisterShortcuts();
    }
    broadcastState();
    broadcastSettings(updated);
    return updated;
  });

  // ─── API Keys ──────────────────────────────────────────────────────

  ipcMain.handle('get-api-keys', (): { openaiApiKey: string; anthropicApiKey: string } => {
    const keys = loadApiKeys();
    // Mask keys for display — only show last 4 chars
    return {
      openaiApiKey: keys.openaiApiKey ? `sk-...${keys.openaiApiKey.slice(-4)}` : '',
      anthropicApiKey: keys.anthropicApiKey ? `sk-ant-...${keys.anthropicApiKey.slice(-4)}` : '',
    };
  });

  ipcMain.handle('save-api-keys', (_event, keys: ApiKeys): void => {
    saveApiKeys(keys);
    if (keys.openaiApiKey) {
      currentOpenAIKey = keys.openaiApiKey;
      openaiClient = null;
    }
    if (keys.anthropicApiKey) {
      currentAnthropicKeyForVoice = keys.anthropicApiKey;
      setAnthropicKey(keys.anthropicApiKey);
    }
  });

  // ─── Reports ──────────────────────────────────────────────────────

  ipcMain.handle('get-report-data', (_event, startDate: string, endDate: string, groupId?: string | null): ReportData => {
    const completedTasks = db.getCompletedTasksInRange(startDate, endDate, groupId);
    const taskIds = completedTasks.map(t => t.id);
    const logEntries = db.getLogEntriesInRange(startDate, endDate, taskIds);
    const allGroups = db.getAllGroups();

    const taskEntries: ReportTaskEntry[] = completedTasks.map(task => {
      const group = allGroups.find(g => g.id === task.group_id);
      const taskLogs = logEntries
        .filter(l => l.task_id === task.id)
        .map(l => ({ text: l.cleaned_text || l.transcript, created_at: l.created_at }));

      return {
        task,
        group_name: group?.name ?? 'General',
        log_entries: taskLogs,
      };
    });

    return {
      start_date: startDate,
      end_date: endDate,
      group_filter: groupId ?? null,
      tasks: taskEntries,
      total_tasks: completedTasks.length,
    };
  });

  ipcMain.handle('generate-report-summary', async (_event, startDate: string, endDate: string, groupId?: string | null): Promise<string | null> => {
    const completedTasks = db.getCompletedTasksInRange(startDate, endDate, groupId);
    if (completedTasks.length === 0) return null;

    const taskIds = completedTasks.map(t => t.id);
    const logEntries = db.getLogEntriesInRange(startDate, endDate, taskIds);
    const allGroups = db.getAllGroups();

    const groupMap = new Map<string, { groupName: string; tasks: Array<{ title: string; description: string | null; logTexts: string[] }> }>();

    for (const task of completedTasks) {
      const group = allGroups.find(g => g.id === task.group_id);
      const groupName = group?.name ?? 'General';
      const groupKey = task.group_id ?? 'default';

      if (!groupMap.has(groupKey)) {
        groupMap.set(groupKey, { groupName, tasks: [] });
      }

      const taskLogs = logEntries
        .filter(l => l.task_id === task.id)
        .map(l => l.cleaned_text || l.transcript);

      groupMap.get(groupKey)!.tasks.push({
        title: task.title,
        description: task.description,
        logTexts: taskLogs,
      });
    }

    return generatePeriodSummary({
      startDate,
      endDate,
      tasksByGroup: [...groupMap.values()],
    });
  });

  // ─── Auth & Sync ──────────────────────────────────────────────────

  /**
   * Completes sign-in without ever destroying local work.
   *
   * This previously wiped SQLite and then pulled. If the pull failed the data was
   * already gone, and the renderer's "upload your local data first?" prompt ran
   * *after* the wipe, so it could never save anything. Now: if local content
   * exists we leave it alone and report `hasLocalData`, letting the renderer ask
   * the user to either upload it or explicitly discard it.
   */
  async function completeSignIn(user: NonNullable<Awaited<ReturnType<typeof startEmailAuth>>['user']>) {
    const hasLocalData = db.hasLocalUserData();
    setSyncMode('synced');
    updateState({ syncMode: 'synced', authUser: user, syncStatus: 'syncing' });

    try {
      if (!hasLocalData) {
        db.wipeSqliteData();
        await pullAll();
      }
      subscribeToChanges(user.id);
      updateState({ syncStatus: 'idle', groups: db.getAllGroups() });
    } catch (err) {
      console.error('[auth] Post-sign-in sync failed:', err);
      updateState({ syncStatus: 'error', groups: db.getAllGroups() });
    }

    return hasLocalData;
  }

  ipcMain.handle('sign-in-email', async (_event, email: string, password: string) => {
    initSupabaseClient();
    const result = await startEmailAuth(email, password);
    if (!result.user) return { ...result, hasLocalData: false };
    const hasLocalData = await completeSignIn(result.user);
    return { ...result, hasLocalData };
  });

  ipcMain.handle('sign-up-email', async (_event, email: string, password: string) => {
    initSupabaseClient();
    const result = await startEmailSignUp(email, password);
    if (!result.user) return { ...result, hasLocalData: false };
    const hasLocalData = await completeSignIn(result.user);
    return { ...result, hasLocalData };
  });

  /**
   * User explicitly chose to abandon local data in favour of the cloud account.
   * This is the only path that may destroy local rows.
   */
  ipcMain.handle('discard-local-data', async () => {
    updateState({ syncStatus: 'syncing' });
    try {
      db.wipeSqliteData();
      await pullAll();
      updateState({ syncStatus: 'idle', groups: db.getAllGroups() });
      return { error: null };
    } catch (err) {
      console.error('[sync] discard-local-data failed:', err);
      updateState({ syncStatus: 'error', groups: db.getAllGroups() });
      return { error: err instanceof Error ? err.message : 'Sync failed' };
    }
  });

  ipcMain.handle('sign-out', async () => {
    unsubscribeRealtime();
    await syncSignOut();
    db.initDatabase();
    updateState({ syncMode: 'local', syncStatus: 'idle', authUser: null, groups: db.getAllGroups() });
  });

  ipcMain.handle('get-sync-status', () => {
    const state = getState();
    return { mode: state.syncMode, status: state.syncStatus, user: state.authUser };
  });

  ipcMain.handle('upload-local-data', async () => {
    updateState({ syncStatus: 'syncing' });
    const result = await uploadExistingData();
    updateState({ syncStatus: 'idle' });
    return result;
  });

  ipcMain.handle('sync-now', async () => {
    updateState({ syncStatus: 'syncing' });
    try {
      // Push first: this used to wipe (which deletes _sync_queue) and only then
      // call processQueue, so every edit made while offline was discarded rather
      // than sent. pullAll is cursor-driven and idempotent, so no wipe is needed.
      await processQueue();
      await pullAll();
      updateState({ syncStatus: 'idle', groups: db.getAllGroups() });
    } catch (err) {
      console.error('[sync] sync-now failed:', err);
      updateState({ syncStatus: 'error', groups: db.getAllGroups() });
    }
  });
}
