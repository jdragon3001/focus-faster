import { app, BrowserWindow, globalShortcut, Tray, Menu, nativeImage, ipcMain } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { config } from 'dotenv';

// Load environment variables from .env
config();

// Verify better-sqlite3 can be imported in the main process
import Database from 'better-sqlite3';
console.log('[main] better-sqlite3 loaded successfully:', typeof Database);

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

let overlayWindow: BrowserWindow | null = null;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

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
    // Hide overlay when it loses focus (acts like Esc)
    win.hide();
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

  return win;
}

function createTrayIcon(): nativeImage {
  // Create a 32x32 tray icon (renders as 16x16pt on Retina) using a data URL with an SVG circle
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="8" fill="black"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const icon = nativeImage.createFromDataURL(dataUrl);
  icon.setTemplateImage(true);
  return icon;
}

function createTray(): Tray {
  const icon = createTrayIcon();
  const newTray = new Tray(icon);
  newTray.setToolTip('Focus — No active task');

  // Left-click opens main window
  newTray.on('click', () => {
    showMainWindow();
  });

  // Right-click shows context menu
  const contextMenu = Menu.buildFromTemplate([
    { label: 'No active task', enabled: false },
    { type: 'separator' },
    { label: 'Open Log', accelerator: 'CmdOrCtrl+Shift+L', click: () => showMainWindow() },
    { label: 'New Task', accelerator: 'CmdOrCtrl+Shift+Alt+Space', click: () => showOverlay('new-task') },
    { label: 'Log Update', accelerator: 'CmdOrCtrl+Shift+Space', click: () => showOverlay('task') },
    { type: 'separator' },
    { label: 'End Session', enabled: false },
    { label: 'Mark Task Complete', enabled: false },
    { type: 'separator' },
    { label: 'Quit Focus', click: () => app.quit() },
  ]);
  newTray.setContextMenu(contextMenu);

  return newTray;
}

function showOverlay(mode: 'task' | 'new-task' = 'task') {
  if (!overlayWindow) return;

  console.log(`[main] Showing overlay in ${mode} mode`);

  if (overlayWindow.isVisible()) {
    overlayWindow.hide();
    return;
  }

  // Position at default (24px from top-left) if not previously set
  const bounds = overlayWindow.getBounds();
  if (bounds.x === 0 && bounds.y === 0) {
    overlayWindow.setPosition(24, 24);
  }

  overlayWindow.show();
  overlayWindow.focus();
}

function showMainWindow() {
  if (!mainWindow) return;

  console.log('[main] Showing main window');

  if (mainWindow.isVisible()) {
    mainWindow.focus();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function registerGlobalShortcuts() {
  // Cmd+Shift+Space — toggle overlay (task mode)
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    console.log('[shortcut] Cmd+Shift+Space pressed — toggle overlay');
    showOverlay('task');
  });

  // Cmd+Shift+Alt+Space — show overlay in new-task mode
  globalShortcut.register('CommandOrControl+Shift+Alt+Space', () => {
    console.log('[shortcut] Cmd+Shift+Alt+Space pressed — new task mode');
    showOverlay('new-task');
  });

  // Cmd+Shift+L — show/focus main window
  globalShortcut.register('CommandOrControl+Shift+L', () => {
    console.log('[shortcut] Cmd+Shift+L pressed — show main window');
    showMainWindow();
  });
}

// IPC handlers
ipcMain.handle('get-state', () => {
  return {
    currentTaskId: null,
    activeSession: null,
    tasks: [],
    overlayMode: 'hidden',
    overlayPosition: { x: 24, y: 24 },
    isRecording: false,
    isTranscribing: false,
  };
});

// App lifecycle
app.on('ready', () => {
  overlayWindow = createOverlayWindow();
  mainWindow = createMainWindow();
  tray = createTray();
  registerGlobalShortcuts();

  console.log('[main] Focus app ready');
});

// Don't quit when all windows are closed — this is a menu bar app
app.on('window-all-closed', () => {
  // Do nothing on macOS; the app lives in the tray
});

app.on('activate', () => {
  showMainWindow();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
