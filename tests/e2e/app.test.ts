import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import path from 'path';
import fs from 'fs';

const mainPath = path.resolve(__dirname, '../../.vite/build/main.js');

test.beforeAll(() => {
  if (!fs.existsSync(mainPath)) {
    throw new Error(
      'E2E build not found at .vite/build/main.js. Run `npm run test:build` first.'
    );
  }
});

let app: ElectronApplication;

test.afterEach(async () => {
  if (app) {
    await app.close().catch(() => {});
  }
});

test('app launches and creates windows', async () => {
  app = await electron.launch({
    args: [mainPath],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
  });

  // Wait for the app to create windows — listen for the 'window' event
  const firstWindow = await app.firstWindow();
  expect(firstWindow).toBeTruthy();
  await firstWindow.waitForLoadState('domcontentloaded');

  // Wait a moment for second window to be created
  await new Promise((r) => setTimeout(r, 2000));

  // Verify windows were created via main process
  const windowCount = await app.evaluate(async ({ BrowserWindow }) => {
    return BrowserWindow.getAllWindows().length;
  });
  expect(windowCount).toBeGreaterThanOrEqual(2);
});

test('overlay window is always-on-top', async () => {
  app = await electron.launch({
    args: [mainPath],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
  });

  await app.firstWindow();
  await new Promise((r) => setTimeout(r, 2000));

  const hasAlwaysOnTop = await app.evaluate(async ({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    return windows.some((w) => w.isAlwaysOnTop());
  });
  expect(hasAlwaysOnTop).toBe(true);
});

test('main window has correct minimum size', async () => {
  app = await electron.launch({
    args: [mainPath],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
  });

  await app.firstWindow();
  await new Promise((r) => setTimeout(r, 2000));

  const mainWindowBounds = await app.evaluate(async ({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    const main = windows.find((w) => !w.isAlwaysOnTop() && w.getBounds().width >= 720);
    return main ? main.getBounds() : null;
  });

  expect(mainWindowBounds).toBeTruthy();
  expect(mainWindowBounds!.width).toBeGreaterThanOrEqual(720);
  expect(mainWindowBounds!.height).toBeGreaterThanOrEqual(500);
});

test('IPC handlers are registered and functional', async () => {
  app = await electron.launch({
    args: [mainPath],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
  });

  const window = await app.firstWindow();
  await window.waitForLoadState('domcontentloaded');

  // Test that the state IPC handler works (proves DB + state + IPC are all wired up)
  const state = await app.evaluate(async ({ ipcMain }) => {
    // Simulate an IPC call to get-state by invoking the handler directly
    // ipcMain._invokeHandlers is Electron's internal map of handle() channels
    const handler = (ipcMain as any)._invokeHandlers?.get('get-state');
    if (!handler) return null;
    return await handler({ sender: {} }, 'get-state');
  });

  expect(state).toBeTruthy();
  expect(state).toHaveProperty('currentTaskId');
  expect(state).toHaveProperty('tasks');
  expect(Array.isArray(state.tasks)).toBe(true);
});
