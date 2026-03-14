import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppState } from '../src/shared/types';
import type { Task } from '../src/shared/types';

// Injected by ipc-handlers after DB is ready
let tasksFetcher: (() => Task[]) | null = null;
export function setTasksFetcher(fn: () => Task[]): void {
  tasksFetcher = fn;
}

const SETTINGS_DIR = path.join(app.getPath('userData'), 'data');
const SETTINGS_FILE = path.join(SETTINGS_DIR, 'settings.json');

interface PersistedSettings {
  overlayPosition: { x: number; y: number };
  currentTaskId: string | null;
}

const DEFAULT_STATE: AppState = {
  currentTaskId: null,
  activeSession: null,
  tasks: [],
  overlayMode: 'hidden',
  overlayPosition: { x: 24, y: 24 },
  isRecording: false,
  isTranscribing: false,
};

let state: AppState = { ...DEFAULT_STATE };

function loadPersistedSettings(): Partial<PersistedSettings> {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
      return parsed;
    }
  } catch (err) {
    console.error('[state] Failed to load persisted settings:', err);
  }
  return {};
}

function persistSettings(): void {
  try {
    if (!fs.existsSync(SETTINGS_DIR)) {
      fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    }
    const settings: PersistedSettings = {
      overlayPosition: state.overlayPosition,
      currentTaskId: state.currentTaskId,
    };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (err) {
    console.error('[state] Failed to persist settings:', err);
  }
}

export function initState(): void {
  const persisted = loadPersistedSettings();
  state = {
    ...DEFAULT_STATE,
    ...(persisted.overlayPosition != null ? { overlayPosition: persisted.overlayPosition } : {}),
    ...(persisted.currentTaskId !== undefined ? { currentTaskId: persisted.currentTaskId } : {}),
  };
  console.log('[state] Initialized state:', JSON.stringify(state));
}

export function getState(): AppState {
  return { ...state, tasks: tasksFetcher ? tasksFetcher() : state.tasks };
}

export function updateState(partial: Partial<AppState>): void {
  const prevOverlayPosition = state.overlayPosition;
  const prevCurrentTaskId = state.currentTaskId;

  state = { ...state, ...partial };

  broadcastState();

  // Persist if overlayPosition or currentTaskId changed
  const positionChanged =
    partial.overlayPosition !== undefined &&
    (partial.overlayPosition.x !== prevOverlayPosition.x ||
      partial.overlayPosition.y !== prevOverlayPosition.y);
  const taskIdChanged =
    partial.currentTaskId !== undefined && partial.currentTaskId !== prevCurrentTaskId;

  if (positionChanged || taskIdChanged) {
    persistSettings();
  }
}

export function broadcastState(): void {
  const allWindows = BrowserWindow.getAllWindows();
  const currentState = getState();
  for (const win of allWindows) {
    try {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('state-update', currentState);
      }
    } catch {
      // Window or webContents destroyed mid-iteration — safe to ignore
    }
  }
}
