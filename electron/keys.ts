import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

export interface ApiKeys {
  openaiApiKey: string;
  anthropicApiKey: string;
}

function getKeysFilePath(): string {
  return path.join(app.getPath('userData'), 'data', 'keys.json');
}

export function saveApiKeys(keys: ApiKeys): void {
  const filePath = getKeysFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(keys), 'utf-8');
}

export function loadApiKeys(): ApiKeys {
  const filePath = getKeysFilePath();
  if (!fs.existsSync(filePath)) {
    return { openaiApiKey: '', anthropicApiKey: '' };
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ApiKeys;
  } catch {
    return { openaiApiKey: '', anthropicApiKey: '' };
  }
}
