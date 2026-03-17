// Mock electron module for unit tests running under Node.js (Vitest)
import { tmpdir } from 'os';
import path from 'path';

const testDataDir = path.join(tmpdir(), 'focus-test-' + process.pid);

export const app = {
  getPath: (name: string) => {
    if (name === 'userData') return testDataDir;
    return tmpdir();
  },
  quit: () => {},
  on: () => {},
  getName: () => 'Focus',
  getVersion: () => '1.0.0',
};

export class BrowserWindow {
  static getAllWindows() {
    return [];
  }
  webContents = {
    send: () => {},
    isDestroyed: () => false,
  };
  isDestroyed() {
    return false;
  }
}

export const ipcMain = {
  handle: () => {},
  on: () => {},
  removeHandler: () => {},
};

export const globalShortcut = {
  register: () => true,
  unregisterAll: () => {},
  isRegistered: () => false,
};

export const screen = {
  getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
};

export const Menu = {
  buildFromTemplate: () => ({}),
};

export const Tray = class {
  setContextMenu() {}
  setToolTip() {}
  on() {}
};

export const nativeImage = {
  createFromDataURL: () => ({ setTemplateImage: () => {} }),
};

export default {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  screen,
  Menu,
  Tray,
  nativeImage,
};
