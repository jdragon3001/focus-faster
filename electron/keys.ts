import { safeStorage, app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

export interface ApiKeys {
  openaiApiKey: string;
  anthropicApiKey: string;
}

function getKeysFilePath(): string {
  return path.join(app.getPath('userData'), 'data', 'keys.enc');
}

export function saveApiKeys(keys: ApiKeys): void {
  const filePath = getKeysFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(JSON.stringify(keys));
    fs.writeFileSync(filePath, encrypted);
  } else {
    fs.writeFileSync(filePath, JSON.stringify(keys), 'utf-8');
  }
}

export function loadApiKeys(): ApiKeys {
  const filePath = getKeysFilePath();
  if (!fs.existsSync(filePath)) {
    return { openaiApiKey: '', anthropicApiKey: '' };
  }
  try {
    const data = fs.readFileSync(filePath);
    const json = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(data)
      : data.toString('utf-8');
    return JSON.parse(json) as ApiKeys;
  } catch {
    return { openaiApiKey: '', anthropicApiKey: '' };
  }
}
