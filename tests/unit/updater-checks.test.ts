import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Separate file from updater.test.ts because these need app.isPackaged = true
// and per-test control of the mocked autoUpdater, which the pure isNewerVersion
// tests deliberately do without.

const listeners = new Map<string, (...args: unknown[]) => void>();
const setFeedURL = vi.fn();
const checkForUpdates = vi.fn();

vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '1.0.0' },
  autoUpdater: {
    on: (event: string, cb: (...args: unknown[]) => void) => { listeners.set(event, cb); },
    setFeedURL: (...args: unknown[]) => setFeedURL(...args),
    checkForUpdates: () => checkForUpdates(),
    quitAndInstall: () => {},
  },
  dialog: { showMessageBox: vi.fn().mockResolvedValue({ response: 1 }) },
}));

// updater.ts keeps module-level state (the staged-update flag). Without a fresh
// module per test that state leaks forward and later tests assert against a
// version of the module that has already given up checking — which made one of
// these tests pass for entirely the wrong reason.
async function loadUpdater() {
  vi.resetModules();
  return (await import('../../electron/updater')).initAutoUpdater;
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

function feedResponse(version: string) {
  return {
    ok: true,
    json: async () => ({ version, url: 'https://example.test/Focus.zip', notes: '' }),
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  listeners.clear();
  setFeedURL.mockClear();
  checkForUpdates.mockClear();
  vi.useFakeTimers();
  fetchMock = vi.fn().mockResolvedValue(feedResponse('1.0.1'));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('scheduled update checks', () => {
  it('re-runs the version gate on every check, not just the first', async () => {
    // Regression: the feed URL used to latch after the first successful gate, so
    // later interval checks called checkForUpdates() with no version comparison.
    // A static file host always answers 200, which Squirrel.Mac reads as "update
    // available" — so every 6 hours it re-downloaded the running build and
    // re-prompted someone who had already chosen "Later".
    const initAutoUpdater = await loadUpdater();
    initAutoUpdater();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SIX_HOURS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never re-stages a version it already holds, but still takes a newer one', async () => {
    const initAutoUpdater = await loadUpdater();
    initAutoUpdater();
    await vi.advanceTimersByTimeAsync(0);
    expect(checkForUpdates).toHaveBeenCalledTimes(1);

    // Squirrel finished downloading 1.0.1; it installs on next launch.
    listeners.get('update-downloaded')?.({}, 'notes', '1.0.1');
    await vi.advanceTimersByTimeAsync(0);

    // The feed still advertises 1.0.1. Re-pointing Squirrel at it would download
    // the same build again and re-prompt someone who already chose "Later".
    await vi.advanceTimersByTimeAsync(SIX_HOURS * 3);
    expect(checkForUpdates).toHaveBeenCalledTimes(1);

    // But checks must not latch off: this is a menu bar app that runs for weeks,
    // so a release published after the staged one still has to be picked up.
    fetchMock.mockResolvedValue(feedResponse('1.0.2'));
    await vi.advanceTimersByTimeAsync(SIX_HOURS);
    expect(checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('never points Squirrel at a feed that is not newer than the running build', async () => {
    fetchMock.mockResolvedValue(feedResponse('1.0.0'));

    const initAutoUpdater = await loadUpdater();
    initAutoUpdater();
    await vi.advanceTimersByTimeAsync(0);

    expect(setFeedURL).not.toHaveBeenCalled();
    expect(checkForUpdates).not.toHaveBeenCalled();
  });

  it('survives an unreachable feed without scheduling anything harmful', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    const initAutoUpdater = await loadUpdater();
    initAutoUpdater();
    await vi.advanceTimersByTimeAsync(0);

    expect(setFeedURL).not.toHaveBeenCalled();
    expect(checkForUpdates).not.toHaveBeenCalled();

    // Recovers on the next interval rather than latching into a dead state.
    fetchMock.mockResolvedValue(feedResponse('1.0.1'));
    await vi.advanceTimersByTimeAsync(SIX_HOURS);
    expect(checkForUpdates).toHaveBeenCalledTimes(1);
  });
});
