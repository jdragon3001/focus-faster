import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { app, safeStorage } from 'electron';
import { readSecureJson, writeSecureJson } from '../../electron/secure-store';

const FILE = 'secure-store-test.json';
const filePath = () => path.join(app.getPath('userData'), 'data', FILE);

function cleanup() {
  try {
    fs.rmSync(filePath());
  } catch {
    // Not there; fine.
  }
}

beforeEach(cleanup);
afterEach(() => {
  cleanup();
  (safeStorage as unknown as { __setEncryptionAvailable: (v: boolean) => void })
    .__setEncryptionAvailable(false);
});

function setEncryption(available: boolean) {
  (safeStorage as unknown as { __setEncryptionAvailable: (v: boolean) => void })
    .__setEncryptionAvailable(available);
}

describe('secure-store', () => {
  it('returns the fallback when the file does not exist', () => {
    expect(readSecureJson(FILE, { a: 1 })).toEqual({ a: 1 });
  });

  it('round-trips a value when encryption is available', () => {
    setEncryption(true);
    writeSecureJson(FILE, { token: 'refresh-abc' });

    expect(readSecureJson(FILE, {})).toEqual({ token: 'refresh-abc' });
  });

  it('does not leave the secret readable as plaintext on disk', () => {
    setEncryption(true);
    writeSecureJson(FILE, { token: 'refresh-abc' });

    const onDisk = fs.readFileSync(filePath(), 'utf-8');
    expect(onDisk).not.toContain('refresh-abc');
  });

  it('migrates an existing plaintext file to encrypted on first read', () => {
    // Written by an older build, before encryption existed.
    fs.mkdirSync(path.dirname(filePath()), { recursive: true });
    fs.writeFileSync(filePath(), JSON.stringify({ token: 'legacy-plain' }), 'utf-8');

    setEncryption(true);
    expect(readSecureJson(FILE, {})).toEqual({ token: 'legacy-plain' });

    const onDisk = fs.readFileSync(filePath(), 'utf-8');
    expect(onDisk).not.toContain('legacy-plain');
    expect(readSecureJson(FILE, {})).toEqual({ token: 'legacy-plain' });
  });

  it('falls back to plaintext when the OS offers no encryption backend', () => {
    setEncryption(false);
    writeSecureJson(FILE, { token: 'no-keychain' });

    expect(readSecureJson(FILE, {})).toEqual({ token: 'no-keychain' });
  });

  it('returns the fallback rather than throwing on corrupt contents', () => {
    fs.mkdirSync(path.dirname(filePath()), { recursive: true });
    fs.writeFileSync(filePath(), 'not json{{{', 'utf-8');

    expect(readSecureJson(FILE, { safe: true })).toEqual({ safe: true });
  });
});
