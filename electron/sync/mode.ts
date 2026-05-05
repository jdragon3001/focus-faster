import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { SyncMode } from '../../src/shared/types';

let currentMode: SyncMode = 'local';

function getModeFilePath(): string {
  return path.join(app.getPath('userData'), 'data', 'sync-mode.json');
}

export function initSyncMode(): SyncMode {
  try {
    const filePath = getModeFilePath();
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (raw.mode === 'synced') {
        currentMode = 'synced';
      }
    }
  } catch {
    currentMode = 'local';
  }
  return currentMode;
}

export function getSyncMode(): SyncMode {
  return currentMode;
}

export function setSyncMode(mode: SyncMode): void {
  currentMode = mode;
  try {
    const filePath = getModeFilePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify({ mode }), 'utf-8');
  } catch (err) {
    console.error('[sync/mode] Failed to persist mode:', err);
  }
}
