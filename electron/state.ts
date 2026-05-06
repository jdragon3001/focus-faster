import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppState, Settings } from '../src/shared/types';
import type { Task } from '../src/shared/types';

// Injected by ipc-handlers after DB is ready. Receives the raw module state
// as an argument — NOT the result of getState() — so the fetcher can read
// fields like activeGroupId without re-entering getState and causing an
// infinite recursion (getState → tasksFetcher → getState → …).
let tasksFetcher: ((state: AppState) => Task[]) | null = null;
export function setTasksFetcher(fn: (state: AppState) => Task[]): void {
  tasksFetcher = fn;
}

function getSettingsDir(): string {
  return path.join(app.getPath('userData'), 'data');
}
function getSettingsFile(): string {
  return path.join(getSettingsDir(), 'settings.json');
}

export const DEFAULT_SETTINGS: Settings = {
  taskCompletionBehavior: 'completed',
  shortcuts: {
    voiceCommand: 'Alt+Space',
    viewTask: 'Alt+B',
    mainWindow: 'Alt+V',
  },
  overlayDismiss: 3,
  newTaskDismiss: 2.5,
  hideMainOnOverlay: true,
  theme: 'dark',
};

interface PersistedSettings {
  overlayPosition: { x: number; y: number };
  currentTaskId: string | null;
  activeGroupId?: string | null;
  userSettings?: Partial<Settings>;
}

let userSettings: Settings = { ...DEFAULT_SETTINGS };

const DEFAULT_STATE: AppState = {
  currentTaskId: null,
  activeSession: null,
  tasks: [],
  groups: [],
  activeGroupId: null,
  overlayMode: 'hidden',
  overlayPosition: { x: 24, y: 24 },
  isRecording: false,
  isTranscribing: false,
  syncMode: 'local',
  syncStatus: 'idle',
  authUser: null,
};

let state: AppState = { ...DEFAULT_STATE };

function loadPersistedSettings(): Partial<PersistedSettings> {
  try {
    const SETTINGS_FILE = getSettingsFile();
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
    const SETTINGS_DIR = getSettingsDir();
    const SETTINGS_FILE = getSettingsFile();
    if (!fs.existsSync(SETTINGS_DIR)) {
      fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    }
    const settings: PersistedSettings = {
      overlayPosition: state.overlayPosition,
      currentTaskId: state.currentTaskId,
      activeGroupId: state.activeGroupId,
      userSettings,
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
    ...(persisted.activeGroupId !== undefined ? { activeGroupId: persisted.activeGroupId } : {}),
  };
  // Merge persisted user settings with defaults
  if (persisted.userSettings) {
    const persistedShortcuts = persisted.userSettings.shortcuts as Record<string, string> | undefined;
    const migratedShortcuts = { ...DEFAULT_SETTINGS.shortcuts };
    if (persistedShortcuts) {
      if (persistedShortcuts.voiceCommand) migratedShortcuts.voiceCommand = persistedShortcuts.voiceCommand;
      else if (persistedShortcuts.logUpdate) migratedShortcuts.voiceCommand = persistedShortcuts.logUpdate;
      if (persistedShortcuts.viewTask) migratedShortcuts.viewTask = persistedShortcuts.viewTask;
      if (persistedShortcuts.mainWindow) migratedShortcuts.mainWindow = persistedShortcuts.mainWindow;
    }
    userSettings = {
      ...DEFAULT_SETTINGS,
      ...persisted.userSettings,
      shortcuts: migratedShortcuts,
    };
  }
  console.log('[state] Initialized state:', JSON.stringify(state));
}

export function getSettings(): Settings {
  return { ...userSettings };
}

export function resetSettings(): Settings {
  userSettings = { ...DEFAULT_SETTINGS };
  persistSettings();
  return { ...userSettings };
}

export function updateSettings(partial: Partial<Settings>): Settings {
  if (partial.shortcuts) {
    userSettings = {
      ...userSettings,
      ...partial,
      shortcuts: { ...userSettings.shortcuts, ...partial.shortcuts },
    };
  } else {
    userSettings = { ...userSettings, ...partial };
  }
  persistSettings();
  return { ...userSettings };
}

export function getState(): AppState {
  return { ...state, tasks: tasksFetcher ? tasksFetcher(state) : state.tasks };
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

  const groupIdChanged = partial.activeGroupId !== undefined;

  if (positionChanged || taskIdChanged || groupIdChanged) {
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
