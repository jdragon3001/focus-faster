import { app, autoUpdater, dialog } from 'electron';
import { getSupabaseUrl } from './sync/supabase-client';

// Electron's built-in autoUpdater (Squirrel) rather than electron-updater: Forge
// already produces exactly the artifacts Squirrel wants — a signed .zip for
// Squirrel.Mac and RELEASES + .nupkg for Squirrel.Windows — so this needs no new
// dependency. Releases are served from the public `app-releases` storage bucket.
//
// Layout in the bucket:
//   darwin/<arch>/latest.json   { "version": "1.0.1", "url": "<...>.zip", "notes": "" }
//   win32/<arch>/RELEASES       (plus the .nupkg files it references)
const feedBase = (): string => `${getSupabaseUrl()}/storage/v1/object/public/app-releases`;

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

interface DarwinFeed {
  version: string;
  url: string;
  notes?: string;
}

// Squirrel.Mac has no "no update available" response for a static file host — it
// treats any 200 as an update and will re-download the running version forever.
// So we gate on the version ourselves before ever pointing Squirrel at the feed.
export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (v: string): number[] =>
    v.trim().replace(/^v/, '').split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);

  const a = parse(candidate);
  const b = parse(current);

  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

async function fetchDarwinFeed(url: string): Promise<DarwinFeed | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return null;

    const feed = (await response.json()) as Partial<DarwinFeed>;
    if (typeof feed?.version !== 'string' || typeof feed?.url !== 'string') return null;
    // The zip is fetched by Squirrel, which validates that its code signature
    // matches the running app — but only ever over TLS.
    if (!feed.url.startsWith('https://')) return null;

    return feed as DarwinFeed;
  } catch {
    return null;
  }
}

let winFeedConfigured = false;
// The version already downloaded and waiting to install. Checks continue after
// this is set — they just have to clear a higher bar, so a build we already hold
// is not fetched twice while a genuinely newer release still gets picked up.
let stagedVersion: string | null = null;

async function check(): Promise<void> {
  try {
    if (process.platform === 'darwin') {
      // The version gate has to run on EVERY check, not just the first. A static
      // file host always answers 200, which Squirrel.Mac reads as "update
      // available" — so latching the gate meant each later interval re-downloaded
      // the running version and re-prompted someone who had chosen "Later".
      const feedUrl = `${feedBase()}/darwin/${process.arch}/latest.json`;
      const feed = await fetchDarwinFeed(feedUrl);
      if (!feed) return;

      // Compare against whatever is already staged, not just the running build.
      // Returning early whenever anything was staged meant one "Later" click
      // stopped all update checks until the app restarted — and this is a menu
      // bar app that can run for weeks.
      const bar = stagedVersion ?? app.getVersion();
      if (!isNewerVersion(feed.version, bar)) return;

      // Squirrel.Mac reads the `url` key out of this same document.
      autoUpdater.setFeedURL({ url: feedUrl });
    } else if (stagedVersion) {
      // Squirrel.Windows does its own comparison, but it has no way to know what
      // we already downloaded, so re-checking would re-fetch the staged build.
      return;
    } else if (!winFeedConfigured) {
      // Squirrel.Windows reads the RELEASES manifest in this directory and does
      // its own version comparison, so no pre-flight check is needed.
      autoUpdater.setFeedURL({ url: `${feedBase()}/win32/${process.arch}` });
      winFeedConfigured = true;
    }

    autoUpdater.checkForUpdates();
  } catch (error) {
    // On macOS setFeedURL throws synchronously when the running app has no valid
    // code signature, which never reaches the 'error' listener. An update check
    // must never be able to take the app down.
    console.error('[updater]', error instanceof Error ? error.message : error);
  }
}

export function initAutoUpdater(): void {
  // Unpackaged builds have no code signature for Squirrel to validate, and
  // Squirrel has no Linux implementation at all.
  if (!app.isPackaged) return;
  if (process.platform !== 'darwin' && process.platform !== 'win32') return;

  autoUpdater.on('update-downloaded', async (_event, releaseNotes, releaseName) => {
    stagedVersion = releaseName ?? 'pending';

    const { response } = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Restart Now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      message: `Focus ${releaseName ?? ''}`.trim() + ' is ready to install.',
      detail: releaseNotes || 'The update installs when you restart.',
    });

    if (response === 0) autoUpdater.quitAndInstall();
  });

  // A failed update check must never take the app down with it — an unreachable
  // bucket or an unsigned build is a non-event for someone trying to work.
  autoUpdater.on('error', (error) => {
    console.error('[updater]', error.message);
  });

  void check();
  setInterval(() => void check(), CHECK_INTERVAL_MS).unref();
}
