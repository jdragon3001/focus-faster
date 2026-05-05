import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

let tokens: Record<string, string> = {};
let loaded = false;

function getTokenFilePath(): string {
  return path.join(app.getPath('userData'), 'data', 'supabase-tokens.json');
}

function loadTokens(): void {
  if (loaded) return;
  loaded = true;
  try {
    const filePath = getTokenFilePath();
    if (fs.existsSync(filePath)) {
      tokens = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch {
    tokens = {};
  }
}

function persistTokens(): void {
  try {
    const filePath = getTokenFilePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(tokens), 'utf-8');
    fs.chmodSync(filePath, 0o600);
  } catch (err) {
    console.error('[token-store] Failed to persist tokens:', err);
  }
}

export const tokenStore = {
  getItem(key: string): string | null {
    loadTokens();
    return tokens[key] ?? null;
  },
  setItem(key: string, value: string): void {
    loadTokens();
    tokens[key] = value;
    persistTokens();
  },
  removeItem(key: string): void {
    loadTokens();
    delete tokens[key];
    persistTokens();
  },
  clear(): void {
    tokens = {};
    persistTokens();
  },
};
