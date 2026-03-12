import { ipcMain, BrowserWindow } from 'electron';
import { getState, updateState, broadcastState } from './state';
import * as db from './db';
import { analyzeTranscript, generateSessionSummary } from './claude';
import type { OverlayMode } from '../src/shared/types';
import OpenAI from 'openai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';

function broadcastDataChanged(type: string, taskId: string): void {
  BrowserWindow.getAllWindows().forEach(win => {
    if (!win.isDestroyed()) {
      win.webContents.send('data-changed', { type, taskId });
    }
  });
}

let openaiClient: OpenAI | null = null;
function getOpenAI(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return openaiClient;
}

export function registerIpcHandlers(): void {
  // ─── State ────────────────────────────────────────────────────────

  ipcMain.handle('get-state', () => {
    return getState();
  });

  ipcMain.handle('set-current-task', (_event, taskId: string | null) => {
    updateState({ currentTaskId: taskId });
  });

  ipcMain.handle('set-overlay-mode', (_event, mode: OverlayMode) => {
    updateState({ overlayMode: mode });
  });

  ipcMain.handle('save-overlay-position', (_event, position: { x: number; y: number }) => {
    updateState({ overlayPosition: position });
  });

  ipcMain.handle('set-recording', (_event, recording: boolean) => {
    updateState({ isRecording: recording });
  });

  // ─── Tasks ────────────────────────────────────────────────────────

  ipcMain.handle('create-task', (_event, title: string) => {
    const task = db.createTask(title);
    updateState({ tasks: db.getAllTasks(), currentTaskId: task.id });
    return task;
  });

  ipcMain.handle('update-task', (_event, taskId: string, updates: { title?: string; status?: 'active' | 'completed'; ended_at?: string | null }) => {
    const task = db.updateTask(taskId, updates);
    updateState({ tasks: db.getAllTasks() });
    return task;
  });

  ipcMain.handle('get-tasks', () => {
    return db.getAllTasks();
  });

  // ─── Substeps ─────────────────────────────────────────────────────

  ipcMain.handle('create-substep', (_event, taskId: string, text: string, order?: number) => {
    const substep = db.createSubstep(taskId, text, order);
    broadcastDataChanged('substeps', taskId);
    return substep;
  });

  ipcMain.handle('update-substep', (_event, substepId: string, updates: { text?: string; completed?: boolean; completed_at?: string | null }) => {
    const substep = db.updateSubstep(substepId, updates);
    if (substep) {
      broadcastDataChanged('substeps', substep.task_id);
    }
    return substep;
  });

  ipcMain.handle('reorder-substep', (_event, substepId: string, newOrder: number) => {
    const substep = db.reorderSubstep(substepId, newOrder);
    if (substep) {
      broadcastDataChanged('substeps', substep.task_id);
    }
    return substep;
  });

  ipcMain.handle('delete-substep', (_event, substepId: string) => {
    db.deleteSubstep(substepId);
  });

  ipcMain.handle('get-substeps', (_event, taskId: string) => {
    return db.getSubsteps(taskId);
  });

  // ─── Sessions ─────────────────────────────────────────────────────

  ipcMain.handle('start-session', (_event, taskId: string) => {
    const session = db.createSession(taskId);
    updateState({ activeSession: session });
    return session;
  });

  ipcMain.handle('end-session', (_event, sessionId: string) => {
    const session = db.endSession(sessionId);
    updateState({ activeSession: null });

    if (session) {
      // Generate summary asynchronously (don't block the response)
      const taskId = session.task_id;
      const currentTask = db.getTask(taskId);
      const substeps = db.getSubsteps(taskId);
      const sessionLogs = db.getLogEntriesBySession(sessionId);

      generateSessionSummary({
        taskTitle: currentTask?.title || '',
        substeps: substeps.map(s => ({ text: s.text, completed: s.completed })),
        sessionLogs: sessionLogs.map(l => ({ text: l.cleaned_text || l.transcript, created_at: l.created_at })),
      }).then(summary => {
        if (summary) {
          db.updateSession(sessionId, { summary });
          broadcastDataChanged('sessions', taskId);
          broadcastState();
        }
      }).catch(err => {
        console.error('[claude] Summary generation failed:', err);
      });
    }

    return session;
  });

  ipcMain.handle('get-sessions', (_event, taskId: string) => {
    return db.getSessionsByTask(taskId);
  });

  // ─── Audio ────────────────────────────────────────────────────────

  ipcMain.handle('submit-audio', async (_event, audioBuffer: ArrayBuffer) => {
    // 1. Validate state: need an active task and session
    const state = getState();
    const taskId = state.currentTaskId;
    const sessionId = state.activeSession?.id;

    if (!taskId || !sessionId) {
      return { transcript: null, logEntry: null, error: 'No active task or session' };
    }

    // 2. Check for API key early
    if (!process.env.OPENAI_API_KEY) {
      return { transcript: null, logEntry: null, error: 'OPENAI_API_KEY is not set' };
    }

    // 3. Set transcribing state
    updateState({ isTranscribing: true });

    const tempFilePath = path.join(os.tmpdir(), `focus-audio-${randomUUID()}.webm`);

    try {
      // 4. Write audio buffer to a temp file
      const buffer = Buffer.from(audioBuffer);
      fs.writeFileSync(tempFilePath, buffer);

      // 5. Call OpenAI Whisper API
      const openai = getOpenAI();
      const transcription = await openai.audio.transcriptions.create({
        model: 'whisper-1',
        file: fs.createReadStream(tempFilePath),
      });

      // 6. Save log entry to database
      const logEntry = db.createLogEntry(taskId, sessionId, transcription.text);
      broadcastDataChanged('log-entries', taskId);

      // 7. Fire Claude analysis asynchronously (don't block the response)
      const substeps = db.getSubsteps(taskId);
      const recentLogs = db.getLogEntries(taskId).slice(-5);
      const currentTask = db.getTask(taskId);

      analyzeTranscript({
        taskTitle: currentTask?.title || '',
        substeps: substeps.map(s => ({ id: s.id, text: s.text, completed: s.completed })),
        recentLogs: recentLogs.map(l => ({ text: l.cleaned_text || l.transcript, created_at: l.created_at })),
        rawTranscript: transcription.text,
      }).then(analysis => {
        if (!analysis) return;

        // Update cleaned text
        db.updateLogEntry(logEntry.id, { cleaned_text: analysis.cleaned_text });
        broadcastDataChanged('log-entries', taskId);

        // Send completion suggestions to renderers (for toast)
        if (analysis.completed_substep_ids.length > 0) {
          for (const substepId of analysis.completed_substep_ids) {
            const substep = substeps.find(s => s.id === substepId);
            if (substep && !substep.completed) {
              BrowserWindow.getAllWindows().forEach(win => {
                if (!win.isDestroyed()) {
                  win.webContents.send('completion-suggestion', {
                    substepId: substep.id,
                    substepText: substep.text,
                  });
                }
              });
            }
          }
        }

        // Send substep suggestions to renderers
        if (analysis.suggested_substeps.length > 0) {
          BrowserWindow.getAllWindows().forEach(win => {
            if (!win.isDestroyed()) {
              win.webContents.send('substep-suggestions', {
                suggestions: analysis.suggested_substeps,
              });
            }
          });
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
      return { transcript: null, logEntry: null, error: 'Transcription failed' };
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

  // ─── Log Entries ──────────────────────────────────────────────────

  ipcMain.handle('save-log-entry', (_event, taskId: string, sessionId: string, transcript: string) => {
    const entry = db.createLogEntry(taskId, sessionId, transcript);
    broadcastDataChanged('log-entries', taskId);
    return entry;
  });

  ipcMain.handle('update-log-entry', (_event, entryId: string, updates: { cleaned_text?: string; transcript?: string }) => {
    const entry = db.updateLogEntry(entryId, updates);
    if (entry) {
      broadcastDataChanged('log-entries', entry.task_id);
    }
    return entry;
  });

  ipcMain.handle('get-log-entries', (_event, taskId: string) => {
    return db.getLogEntries(taskId);
  });
}
