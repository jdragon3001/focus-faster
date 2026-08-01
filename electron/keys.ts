import { readSecureJson, writeSecureJson } from './secure-store';

export interface ApiKeys {
  openaiApiKey: string;
  anthropicApiKey: string;
}

const KEYS_FILE = 'keys.json';
const EMPTY: ApiKeys = { openaiApiKey: '', anthropicApiKey: '' };

export function saveApiKeys(keys: ApiKeys): void {
  writeSecureJson(KEYS_FILE, keys);
}

export function loadApiKeys(): ApiKeys {
  return readSecureJson<ApiKeys>(KEYS_FILE, EMPTY);
}
