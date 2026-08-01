import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '1.0.0' },
  autoUpdater: { on: () => {}, setFeedURL: () => {}, checkForUpdates: () => {}, quitAndInstall: () => {} },
  dialog: { showMessageBox: vi.fn() },
}));

import { isNewerVersion } from '../../electron/updater';

describe('isNewerVersion', () => {
  it('accepts a higher patch, minor, or major', () => {
    expect(isNewerVersion('1.0.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.1.0', '1.0.9')).toBe(true);
    expect(isNewerVersion('2.0.0', '1.9.9')).toBe(true);
  });

  it('rejects the same version', () => {
    // Squirrel.Mac would otherwise re-download and reinstall the running build
    // on every check, forever, because a static host always answers 200.
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
  });

  it('rejects an older version', () => {
    expect(isNewerVersion('1.0.0', '1.0.1')).toBe(false);
    expect(isNewerVersion('1.9.9', '2.0.0')).toBe(false);
  });

  it('compares numerically, not as strings', () => {
    expect(isNewerVersion('1.0.10', '1.0.9')).toBe(true);
    expect(isNewerVersion('1.0.9', '1.0.10')).toBe(false);
  });

  it('tolerates a v prefix and uneven segment counts', () => {
    expect(isNewerVersion('v1.0.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.1', '1.0.9')).toBe(true);
    expect(isNewerVersion('1.0', '1.0.0')).toBe(false);
  });

  it('ignores prerelease suffixes rather than crashing on them', () => {
    expect(isNewerVersion('1.0.1-beta.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.0.0-beta.1', '1.0.0')).toBe(false);
  });

  it('treats unparseable input as not newer', () => {
    expect(isNewerVersion('', '1.0.0')).toBe(false);
    expect(isNewerVersion('not-a-version', '1.0.0')).toBe(false);
  });
});
