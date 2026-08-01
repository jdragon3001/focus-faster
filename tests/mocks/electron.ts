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

// Stand-in for the OS keychain. Defaults to unavailable so existing tests keep
// exercising the plaintext fallback; secure-store tests flip it on explicitly.
let encryptionAvailable = false;

export const safeStorage = {
  isEncryptionAvailable: () => encryptionAvailable,
  // Not real crypto — but it must not leave the plaintext readable, otherwise
  // tests asserting "the secret isn't on disk in the clear" would pass against
  // a fake that never obscured anything.
  encryptString: (plain: string) =>
    Buffer.from(`enc:${Buffer.from(plain, 'utf-8').toString('base64')}`, 'utf-8'),
  decryptString: (encrypted: Buffer) => {
    const raw = encrypted.toString('utf-8');
    if (!raw.startsWith('enc:')) throw new Error('Ciphertext not valid');
    return Buffer.from(raw.slice(4), 'base64').toString('utf-8');
  },
  /** Test-only control, not part of Electron's real API. */
  __setEncryptionAvailable: (value: boolean) => {
    encryptionAvailable = value;
  },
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
  safeStorage,
};
