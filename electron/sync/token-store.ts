import { readSecureJson, writeSecureJson } from '../secure-store';

const TOKENS_FILE = 'supabase-tokens.json';

let tokens: Record<string, string> = {};
let loaded = false;

function loadTokens(): void {
  if (loaded) return;
  loaded = true;
  tokens = readSecureJson<Record<string, string>>(TOKENS_FILE, {});
}

function persistTokens(): void {
  try {
    writeSecureJson(TOKENS_FILE, tokens);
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
