import { app, safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Reads/writes small JSON blobs encrypted with the OS keychain via Electron's
 * safeStorage.
 *
 * These files hold billing-bearing API keys and Supabase refresh tokens (a
 * refresh token is effectively full account access). Plaintext on disk means any
 * other process running as the same user — or a backup/sync tool watching
 * userData — can read them.
 *
 * Falls back to plaintext when the OS offers no encryption backend (some Linux
 * desktops), because losing the ability to sign in would be worse than the
 * status quo. Existing plaintext files are migrated on first read.
 */

function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

// Files that exist on disk but could not be decrypted. Tracked so the next write
// preserves them instead of destroying credentials we merely failed to read.
const unreadable = new Set<string>();

export function readSecureJson<T>(fileName: string, fallback: T): T {
  const filePath = path.join(app.getPath('userData'), 'data', fileName);
  if (!fs.existsSync(filePath)) return fallback;

  try {
    const raw = fs.readFileSync(filePath);

    if (isEncryptionAvailable()) {
      try {
        return JSON.parse(safeStorage.decryptString(raw)) as T;
      } catch {
        // Could be a pre-encryption plaintext file — but only if it actually
        // parses as JSON. Anything else is an encrypted blob we genuinely cannot
        // read (locked keychain, restored on another machine, changed signing
        // identity). Returning `fallback` silently there would let the very next
        // write overwrite the user's still-valid credentials with `{}`, showing
        // up as an inexplicable sign-out with nothing in the logs.
        try {
          const parsed = JSON.parse(raw.toString('utf-8')) as T;
          writeSecureJson(fileName, parsed);
          return parsed;
        } catch {
          unreadable.add(fileName);
          console.error(
            `[secure-store] ${fileName} exists but could not be decrypted. ` +
            'It will be preserved as a backup rather than overwritten; the user must sign in again.'
          );
          return fallback;
        }
      }
    }

    return JSON.parse(raw.toString('utf-8')) as T;
  } catch (error) {
    console.error(`[secure-store] failed to read ${fileName}:`, error instanceof Error ? error.message : error);
    return fallback;
  }
}

export function writeSecureJson(fileName: string, value: unknown): void {
  const filePath = path.join(app.getPath('userData'), 'data', fileName);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  // Never destroy a blob we failed to decrypt — the keychain may simply have
  // been locked at read time, in which case the data is still recoverable.
  if (unreadable.has(fileName) && fs.existsSync(filePath)) {
    const backup = `${filePath}.unreadable-${Date.now()}`;
    try {
      fs.renameSync(filePath, backup);
      console.error(`[secure-store] preserved undecryptable ${fileName} as ${path.basename(backup)}`);
    } catch (error) {
      console.error(`[secure-store] could not preserve ${fileName}:`, error instanceof Error ? error.message : error);
    }
    unreadable.delete(fileName);
  }

  const json = JSON.stringify(value);

  if (isEncryptionAvailable()) {
    fs.writeFileSync(filePath, safeStorage.encryptString(json));
  } else {
    fs.writeFileSync(filePath, json, 'utf-8');
  }

  // Defence in depth: even encrypted, don't leave it world-readable.
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Best effort; not supported everywhere.
  }
}
