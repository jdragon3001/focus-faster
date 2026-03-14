import { app, BrowserWindow, globalShortcut, ipcMain, Tray, Menu, nativeImage, screen } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { config } from 'dotenv';
import { initDatabase, closeDatabase, endSession, updateTask, getAllTasks } from './db';
import { initState, getState, updateState } from './state';
import { registerIpcHandlers } from './ipc-handlers';

// Load environment variables from .env
config();

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

let overlayWindow: BrowserWindow | null = null;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let trayRebuildInterval: ReturnType<typeof setInterval> | null = null;
let isQuitting = false;

const preloadPath = path.join(__dirname, 'preload.js');

let overlayReady = false;
let lastShowTime = 0;

function createOverlayWindow(): BrowserWindow {
  overlayReady = false;

  const win = new BrowserWindow({
    width: 440,
    height: 240,
    useContentSize: true,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    resizable: false,
    hasShadow: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Don't show in dock on macOS
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (OVERLAY_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(OVERLAY_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, `../renderer/${OVERLAY_WINDOW_VITE_NAME}/index.html`));
  }

  win.webContents.once('did-finish-load', () => {
    overlayReady = true;
    // If a mode was queued while loading, show it now
    if (pendingOverlayMode) {
      const mode = pendingOverlayMode;
      pendingOverlayMode = null;
      showOverlay(mode);
    }
  });

  // When the window is closed/destroyed, null out the reference
  win.on('closed', () => {
    overlayWindow = null;
    overlayReady = false;
    updateState({ overlayMode: 'hidden', isRecording: false, isTranscribing: false });
  });

  win.on('blur', () => {
    const state = getState();
    if (state.isRecording || state.isTranscribing) return;
    if (win.isDestroyed()) return;
    // Don't hide if we just showed the overlay (blur can fire on show)
    if (Date.now() - lastShowTime < 500) return;
    win.hide();
    updateState({ overlayMode: 'hidden' });
  });

  return win;
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 660,
    minWidth: 720,
    minHeight: 500,
    show: false,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (APP_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(APP_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, `../renderer/${APP_WINDOW_VITE_NAME}/index.html`));
  }

  // Show window once content is ready
  win.once('ready-to-show', () => {
    win.show();
  });

  // Null out reference when destroyed
  win.on('closed', () => {
    mainWindow = null;
  });

  // Hide on close instead of quitting (menu bar app behavior)
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  return win;
}

function createTrayIcon(): Electron.NativeImage {
  // Focus target / crosshair icon for the menu bar
  // Template images on macOS: black shapes with alpha, system handles light/dark
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">
    <circle cx="11" cy="11" r="7" fill="none" stroke="black" stroke-width="1.5"/>
    <circle cx="11" cy="11" r="2" fill="black"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const icon = nativeImage.createFromDataURL(dataUrl);
  icon.setTemplateImage(true);
  return icon;
}

function rebuildTrayMenu(): void {
  if (!tray) return;

  const state = getState();
  const currentTask = state.currentTaskId
    ? state.tasks.find(t => t.id === state.currentTaskId)
    : null;
  const hasActiveSession = state.activeSession !== null;

  const contextMenu = Menu.buildFromTemplate([
    {
      label: currentTask ? currentTask.title : 'No active task',
      enabled: false,
    },
    { type: 'separator' },
    { label: 'Open Log', click: () => showMainWindow() },
    { label: 'New Task', accelerator: 'Alt+N', click: () => showOverlay('new-task') },
    { label: 'Log Update', accelerator: 'Alt+Space', click: () => showOverlay('task') },
    { label: 'View Task', accelerator: 'Alt+B', click: () => showOverlay('task', false) },
    { type: 'separator' },
    {
      label: 'End Session',
      enabled: hasActiveSession,
      click: () => {
        if (state.activeSession) {
          endSession(state.activeSession.id);
          updateState({ activeSession: null });
        }
      },
    },
    {
      label: 'Mark Task Complete',
      enabled: currentTask !== null,
      click: () => {
        if (currentTask) {
          if (state.activeSession) {
            endSession(state.activeSession.id);
          }
          updateTask(currentTask.id, { status: 'completed', ended_at: new Date().toISOString() });
          updateState({
            activeSession: null,
            currentTaskId: null,
            tasks: getAllTasks(),
          });
        }
      },
    },
    { type: 'separator' },
    { label: 'Quit Focus', click: () => app.quit() },
  ]);

  tray.setContextMenu(contextMenu);

  // Update tooltip
  tray.setToolTip(currentTask ? `Focus — ${currentTask.title}` : 'Focus — No active task');
}

function createTray(): Tray {
  const icon = createTrayIcon();
  const newTray = new Tray(icon);

  newTray.on('click', () => {
    showMainWindow();
  });

  return newTray;
}

let pendingOverlayMode: 'task' | 'new-task' | null = null;

function showOverlay(mode: 'task' | 'new-task' = 'task', autoRecord = true) {
  try {
    // Recreate if destroyed or missing
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      pendingOverlayMode = mode;
      overlayWindow = createOverlayWindow();
      return;
    }

    // Still loading — queue the mode
    if (!overlayReady) {
      pendingOverlayMode = mode;
      return;
    }

    console.log(`[main] Showing overlay in ${mode} mode`);

    const state = getState();

    // If overlay is visible and recording, treat shortcut as "stop recording"
    if (overlayWindow.isVisible() && state.isRecording) {
      overlayWindow.webContents.send('stop-recording');
      return;
    }

    // If overlay is visible and NOT recording, toggle it off
    if (overlayWindow.isVisible() && !state.isRecording) {
      overlayWindow.hide();
      updateState({ overlayMode: 'hidden' });
      return;
    }

    // Update overlay mode in state so renderer knows which mode to display
    updateState({ overlayMode: mode });

    // Apply saved overlay position from state
    const currentState = getState();
    const pos = currentState.overlayPosition;

    const displays = screen.getAllDisplays();
    const isOnScreen = displays.some(display => {
      const bounds = display.bounds;
      return pos.x >= bounds.x && pos.x < bounds.x + bounds.width &&
             pos.y >= bounds.y && pos.y < bounds.y + bounds.height;
    });

    if (isOnScreen) {
      overlayWindow.setPosition(pos.x, pos.y);
    } else {
      overlayWindow.setPosition(24, 24);
      updateState({ overlayPosition: { x: 24, y: 24 } });
    }

    overlayWindow.show();
    overlayWindow.focus();

    lastShowTime = Date.now();

    // Auto-start recording when opening in task mode (not task-view)
    if (mode === 'task' && autoRecord) {
      overlayWindow.webContents.send('auto-record');
    }
  } catch (err) {
    console.error('[main] showOverlay error, will recreate:', err);
    // Something went wrong — null it out so next call recreates
    overlayWindow = null;
    overlayReady = false;
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
  }

  if (mainWindow.isVisible()) {
    mainWindow.focus();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function registerGlobalShortcuts() {
  // Option+Space — log update (most frequent action)
  globalShortcut.register('Alt+Space', () => {
    showOverlay('task');
  });

  // Option+N — new task
  globalShortcut.register('Alt+N', () => {
    showOverlay('new-task');
  });

  // Option+B — view task (no recording)
  globalShortcut.register('Alt+B', () => {
    showOverlay('task', false);
  });
}

// App lifecycle
app.on('ready', () => {
  // Initialize core systems
  initDatabase();
  initState();
  registerIpcHandlers();

  // Create windows and tray
  overlayWindow = createOverlayWindow();
  mainWindow = createMainWindow();
  tray = createTray();

  // Build initial tray menu and start periodic rebuild
  rebuildTrayMenu();
  trayRebuildInterval = setInterval(rebuildTrayMenu, 2000);

  // Show overlay from renderer (e.g., EmptyState "Create a Task" button)
  ipcMain.handle('show-overlay', (_event: Electron.IpcMainInvokeEvent, mode: string) => {
    showOverlay(mode as 'task' | 'new-task');
  });

  // Resize overlay to fit content
  ipcMain.handle('resize-overlay', (_event: Electron.IpcMainInvokeEvent, height: number) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setContentSize(440, Math.max(height, 60));
    }
  });

  // Debug log relay from overlay renderer
  ipcMain.on('debug-log', (_event: Electron.IpcMainEvent, message: string, data?: Record<string, unknown>) => {
    if (data) {
      console.log(`[overlay] ${message}`, data);
    } else {
      console.log(`[overlay] ${message}`);
    }
  });

  registerGlobalShortcuts();

  console.log('[main] Focus app ready');
});

app.on('window-all-closed', () => {
  // Do nothing on macOS; the app lives in the tray
});

app.on('activate', () => {
  showMainWindow();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  if (trayRebuildInterval) {
    clearInterval(trayRebuildInterval);
    trayRebuildInterval = null;
  }
  globalShortcut.unregisterAll();
  closeDatabase();
});
