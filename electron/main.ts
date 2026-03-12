import { app, BrowserWindow, globalShortcut, Tray, Menu, nativeImage, screen } from 'electron';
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

const preloadPath = path.join(__dirname, 'preload.js');

function createOverlayWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 350,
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

  win.on('blur', () => {
    // Don't hide if recording or transcribing
    const state = getState();
    if (state.isRecording || state.isTranscribing) return;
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

  // Hide on close instead of quitting (menu bar app behavior)
  win.on('close', (e) => {
    e.preventDefault();
    win.hide();
  });

  return win;
}

function createTrayIcon(): Electron.NativeImage {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="8" fill="black"/>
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
    { label: 'Open Log', accelerator: 'CmdOrCtrl+Shift+L', click: () => showMainWindow() },
    { label: 'New Task', accelerator: 'CmdOrCtrl+Shift+Alt+Space', click: () => showOverlay('new-task') },
    { label: 'Log Update', accelerator: 'CmdOrCtrl+Shift+Space', click: () => showOverlay('task') },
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

function showOverlay(mode: 'task' | 'new-task' = 'task') {
  if (!overlayWindow) return;

  console.log(`[main] Showing overlay in ${mode} mode`);

  const state = getState();

  // If overlay is visible and recording, treat shortcut as "stop recording"
  if (overlayWindow.isVisible() && state.isRecording) {
    overlayWindow.webContents.send('stop-recording');
    return;
  }

  // Update overlay mode in state so renderer knows which mode to display
  updateState({ overlayMode: mode });

  if (overlayWindow.isVisible()) {
    overlayWindow.hide();
    updateState({ overlayMode: 'hidden' });
    return;
  }

  // Apply saved overlay position from state (re-read after updateState above)
  const currentState = getState();
  const pos = currentState.overlayPosition;

  // Check if saved position is on-screen
  const displays = screen.getAllDisplays();
  const isOnScreen = displays.some(display => {
    const bounds = display.bounds;
    return pos.x >= bounds.x && pos.x < bounds.x + bounds.width &&
           pos.y >= bounds.y && pos.y < bounds.y + bounds.height;
  });

  if (isOnScreen) {
    overlayWindow.setPosition(pos.x, pos.y);
  } else {
    // Reset to default on primary display
    overlayWindow.setPosition(24, 24);
    updateState({ overlayPosition: { x: 24, y: 24 } });
  }

  overlayWindow.show();
  overlayWindow.focus();
}

function showMainWindow() {
  if (!mainWindow) return;

  if (mainWindow.isVisible()) {
    mainWindow.focus();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function registerGlobalShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    showOverlay('task');
  });

  globalShortcut.register('CommandOrControl+Shift+Alt+Space', () => {
    showOverlay('new-task');
  });

  globalShortcut.register('CommandOrControl+Shift+L', () => {
    showMainWindow();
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

  registerGlobalShortcuts();

  console.log('[main] Focus app ready');
});

app.on('window-all-closed', () => {
  // Do nothing on macOS; the app lives in the tray
});

app.on('activate', () => {
  showMainWindow();
});

app.on('will-quit', () => {
  if (trayRebuildInterval) {
    clearInterval(trayRebuildInterval);
    trayRebuildInterval = null;
  }
  globalShortcut.unregisterAll();
  closeDatabase();
});
