import { app, BrowserWindow, globalShortcut, ipcMain, Tray, Menu, nativeImage, screen, systemPreferences, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import started from 'electron-squirrel-startup';
import { config } from 'dotenv';
import { initDatabase, closeDatabase, updateTask, getAllTasks, deleteTask, getAllGroups } from './db';
import { initState, getState, updateState, getSettings } from './state';
import { initAutoUpdater } from './updater';
import { registerIpcHandlers, setShortcutRegistrar, setDismissTimerClearer, setBlurSuppressionSetter, setOverlayHider, setPillController, setVcPhase, getVcPhase } from './ipc-handlers';
import { initSyncMode, getSyncMode, setTokenStore, initSupabaseClient, refreshSession, handleAuthCallback, tokenStore, pullAll, subscribeToChanges } from './sync';

// Load environment variables — try project .env first, then ~/.focus-faster.env for packaged builds
config();
config({ path: path.join(require('os').homedir(), '.focus-faster.env'), override: false });

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

let overlayWindow: BrowserWindow | null = null;
let mainWindow: BrowserWindow | null = null;
let pillWindow: BrowserWindow | null = null;
let pillReady = false;
let tray: Tray | null = null;
let trayRebuildInterval: ReturnType<typeof setInterval> | null = null;
let isQuitting = false;
let voiceCommandActive = false;

const preloadPath = path.join(__dirname, 'preload.js');

let overlayReady = false;
let lastShowTime = 0;
let suppressNextBlur = false;
let suppressBlurUntil = 0; // timestamp — suppress blur until this time (for post-recording results)
let viewDismissTimer: ReturnType<typeof setTimeout> | null = null;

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
    // Push current settings so renderer gets correct theme without polling
    win.webContents.send('settings-changed', getSettings());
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
    if (suppressNextBlur) {
      suppressNextBlur = false;
      return;
    }
    const state = getState();
    if (state.isRecording || state.isTranscribing) return;
    if (win.isDestroyed()) return;
    // Don't hide if we just showed the overlay (blur can fire on show)
    if (Date.now() - lastShowTime < 500) return;
    // If a view-dismiss timer is running, let it handle the dismiss instead
    if (viewDismissTimer) return;
    // Don't blur-dismiss while showing post-recording results
    if (Date.now() < suppressBlurUntil) return;
    hideOverlay();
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
    // Push current settings so renderer gets correct theme without polling
    win.webContents.send('settings-changed', getSettings());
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

function createPillWindow(): BrowserWindow {
  pillReady = false;

  const primaryDisplay = screen.getPrimaryDisplay();
  const x = Math.round((primaryDisplay.workArea.width - 320) / 2 + primaryDisplay.workArea.x);
  const y = primaryDisplay.workArea.y + 8;

  const win = new BrowserWindow({
    width: 320,
    height: 48,
    useContentSize: true,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    resizable: false,
    focusable: false,
    hasShadow: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (PILL_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(PILL_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, `../renderer/${PILL_WINDOW_VITE_NAME}/index.html`));
  }

  win.webContents.once('did-finish-load', () => {
    pillReady = true;
    win.webContents.send('settings-changed', getSettings());
  });

  win.on('closed', () => {
    pillWindow = null;
    pillReady = false;
  });

  return win;
}

function showPill(): void {
  if (!pillWindow || pillWindow.isDestroyed()) {
    pillWindow = createPillWindow();
  }
  if (!pillReady) return;
  if (!pillWindow.isVisible()) {
    pillWindow.showInactive();
  }
}

function hidePill(): void {
  if (pillWindow && !pillWindow.isDestroyed() && pillWindow.isVisible()) {
    pillWindow.hide();
  }
}

function sendPillState(state: { phase: string; transcript?: string; summary?: string; error?: string }): void {
  if (pillWindow && !pillWindow.isDestroyed() && pillReady) {
    pillWindow.webContents.send('voice-command-pill-state', state);
  }
}

function createTrayIcon(): Electron.NativeImage {
  const iconPath = path.join(__dirname, '..', 'assets', 'icons', 'trayIcon.png');
  const icon2xPath = path.join(__dirname, '..', 'assets', 'icons', 'trayIcon@2x.png');
  let icon: Electron.NativeImage;
  if (fs.existsSync(icon2xPath)) {
    icon = nativeImage.createFromPath(icon2xPath);
    icon = icon.resize({ width: 16, height: 16 });
  } else if (fs.existsSync(iconPath)) {
    icon = nativeImage.createFromPath(iconPath);
  } else {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">
      <circle cx="11" cy="11" r="7" fill="none" stroke="black" stroke-width="1.5"/>
      <circle cx="11" cy="11" r="2" fill="black"/>
    </svg>`;
    const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    icon = nativeImage.createFromDataURL(dataUrl);
  }
  icon.setTemplateImage(true);
  return icon;
}

function rebuildTrayMenu(): void {
  if (!tray) return;

  const shortcuts = getSettings().shortcuts;
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open Log', accelerator: shortcuts.mainWindow, click: () => showMainWindow() },
    { label: 'Voice Command', accelerator: shortcuts.voiceCommand, click: () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const phase = getVcPhase();
      if (phase === 'idle' || phase === 'done' || phase === 'warning' || phase === 'error') {
        voiceCommandActive = true;
        mainWindow.webContents.send('start-voice-recording');
      } else if (phase === 'recording') {
        mainWindow.webContents.send('stop-voice-recording');
      }
    }},
    { label: 'View Task', accelerator: shortcuts.viewTask, click: () => showOverlay('task') },
    { type: 'separator' },
    { label: 'Quit Focus', click: () => app.quit() },
  ]);

  tray.setContextMenu(contextMenu);
  tray.setToolTip('Focus');
}

function createTray(): Tray {
  const icon = createTrayIcon();
  const newTray = new Tray(icon);

  newTray.on('click', () => {
    showMainWindow();
  });

  return newTray;
}

function hideOverlay() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.hide();
  // If hideMainOnOverlay is on, restore the main window now that the overlay is gone
  const settings = getSettings();
  if (settings.hideMainOnOverlay && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.show();
  }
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
      if (viewDismissTimer) {
        clearTimeout(viewDismissTimer);
        viewDismissTimer = null;
      }
      hideOverlay();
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

    // Hide main window if setting is on, so it doesn't appear behind the overlay
    const settings = getSettings();
    if (settings.hideMainOnOverlay && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      mainWindow.hide();
    }

    overlayWindow.show();
    overlayWindow.focus();

    lastShowTime = Date.now();

    // Clear any pending view dismiss timer
    if (viewDismissTimer) {
      clearTimeout(viewDismissTimer);
      viewDismissTimer = null;
    }

    // Auto-start recording when opening in task mode (not task-view)
    if (mode === 'task' && autoRecord) {
      overlayWindow.webContents.send('auto-record');
    }

    // View-task mode (Option+B): auto-dismiss based on settings
    if (mode === 'task' && !autoRecord) {
      const settings = getSettings();
      if (settings.overlayDismiss !== 'manual') {
        const ms = (settings.overlayDismiss as number) * 1000;
        if (ms <= 0 || !isFinite(ms)) return;
        const win = overlayWindow;
        viewDismissTimer = setTimeout(() => {
          viewDismissTimer = null;
          if (win && !win.isDestroyed() && win.isVisible()) {
            hideOverlay();
            updateState({ overlayMode: 'hidden' });
          }
        }, ms);
      }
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

function registerGlobalShortcuts(): Record<string, boolean> {
  globalShortcut.unregisterAll();

  const settings = getSettings();
  const shortcuts = settings.shortcuts;
  const status: Record<string, boolean> = {};

  const withBlurSuppress = (fn: () => void) => () => {
    suppressNextBlur = true;
    setTimeout(() => { suppressNextBlur = false; }, 500);
    fn();
  };

  try {
    status.voiceCommand = globalShortcut.register(shortcuts.voiceCommand, () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const phase = getVcPhase();
      if (phase === 'idle' || phase === 'done' || phase === 'warning' || phase === 'error') {
        voiceCommandActive = true;
        mainWindow.webContents.send('start-voice-recording');
      } else if (phase === 'recording') {
        mainWindow.webContents.send('stop-voice-recording');
      }
    });
  } catch (e) {
    console.error(`[shortcuts] Failed to register voiceCommand (${shortcuts.voiceCommand}):`, e);
    status.voiceCommand = false;
  }

  try {
    status.viewTask = globalShortcut.register(shortcuts.viewTask, withBlurSuppress(() => showOverlay('task')));
  } catch (e) {
    console.error(`[shortcuts] Failed to register viewTask (${shortcuts.viewTask}):`, e);
    status.viewTask = false;
  }

  try {
    status.mainWindow = globalShortcut.register(shortcuts.mainWindow, withBlurSuppress(() => showMainWindow()));
  } catch (e) {
    console.error(`[shortcuts] Failed to register mainWindow (${shortcuts.mainWindow}):`, e);
    status.mainWindow = false;
  }

  return status;
}

// Exported so ipc-handlers can re-register after settings change
export { registerGlobalShortcuts };

// Register custom URL scheme for OAuth deep links
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('focus-app', process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient('focus-app');
}

// Handle deep link on macOS (app already running)
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (url.startsWith('focus-app://auth/')) {
    handleAuthCallback(url).then((user) => {
      if (user) {
        updateState({ authUser: user, syncMode: 'synced', syncStatus: 'idle' });
      }
    }).catch((err) => {
      console.error('[main] Auth callback failed:', err);
    });
  }
});

// App lifecycle
app.on('ready', () => {
  // Allow media (microphone) permission requests to pass through to macOS
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
    } else {
      callback(false);
    }
  });

  // Request microphone access on macOS (shows system dialog if not yet granted)
  if (process.platform === 'darwin') {
    systemPreferences.askForMediaAccess('microphone').catch(() => {});
  }

  // Initialize core systems
  initDatabase();
  initState();

  // Initialize sync system
  const syncMode = initSyncMode();
  setTokenStore(tokenStore);
  updateState({ syncMode });
  if (syncMode === 'synced') {
    initSupabaseClient();
    refreshSession().then(async (user) => {
      if (user) {
        updateState({ authUser: user, syncStatus: 'syncing' });
        try {
          await pullAll();
          subscribeToChanges(user.id);
        } catch (err) {
          console.error('[sync] Startup pull/subscribe failed:', err);
        }
        updateState({ syncStatus: 'idle', groups: getAllGroups() });
      } else {
        updateState({ syncMode: 'local', syncStatus: 'idle', authUser: null });
      }
    }).catch(() => {
      updateState({ syncMode: 'local', syncStatus: 'idle', authUser: null });
    });
  }

  registerIpcHandlers();
  setShortcutRegistrar(registerGlobalShortcuts);
  setDismissTimerClearer(() => {
    if (viewDismissTimer) {
      clearTimeout(viewDismissTimer);
      viewDismissTimer = null;
    }
  });
  setBlurSuppressionSetter((untilMs: number) => {
    suppressBlurUntil = untilMs;
  });
  setOverlayHider(hideOverlay);
  setPillController({
    show: showPill,
    hide: hidePill,
    sendState: sendPillState,
    setActive: (active: boolean) => { voiceCommandActive = active; },
  });

  // Create windows and tray
  overlayWindow = createOverlayWindow();
  mainWindow = createMainWindow();
  pillWindow = createPillWindow();
  tray = createTray();

  // Build initial tray menu and start periodic rebuild
  rebuildTrayMenu();
  trayRebuildInterval = setInterval(rebuildTrayMenu, 2000);

  // Show overlay from renderer (e.g., EmptyState "Create a Task" button)
  ipcMain.handle('show-overlay', (_event: Electron.IpcMainInvokeEvent, mode: string) => {
    showOverlay(mode as 'task' | 'new-task');
  });

  // Show main window from overlay
  ipcMain.handle('show-main-window', () => {
    showMainWindow();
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

  ipcMain.handle('dismiss-pill', () => {
    hidePill();
  });

  registerGlobalShortcuts();
  initAutoUpdater();

  console.log('[main] Focus app ready');
});

app.on('window-all-closed', () => {
  // Do nothing on macOS; the app lives in the tray
});

app.on('activate', () => {
  if (voiceCommandActive) return;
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
