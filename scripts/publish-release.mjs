#!/usr/bin/env node
// Upload the artifacts in out/make/ to the `app-releases` bucket and write the
// feed the desktop auto-updater reads. Node (not bash) so it runs on Windows too.
//
//   node scripts/publish-release.mjs [--dry-run]
//
// Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the root .env.
// Run `npm run make` first, on each platform you are shipping.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUCKET = 'app-releases';
const DRY_RUN = process.argv.includes('--dry-run');

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
    }
  }
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

async function upload(supabaseUrl, serviceKey, objectPath, body, contentType) {
  if (DRY_RUN) {
    const size = typeof body === 'string' ? Buffer.byteLength(body) : body.length;
    console.log(`  [dry-run] ${objectPath} (${(size / 1024 / 1024).toFixed(2)} MB)`);
    return;
  }

  const response = await fetch(
    `${supabaseUrl}/storage/v1/object/${BUCKET}/${objectPath}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': contentType,
        // Releases are immutable, but re-running after a partial failure must not
        // hard-fail on the objects that already landed.
        'x-upsert': 'true',
      },
      body,
    },
  );

  if (!response.ok) {
    fail(`upload of ${objectPath} failed: ${response.status} ${await response.text()}`);
  }
  console.log(`  uploaded ${objectPath}`);
}

loadEnv();

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl) fail('SUPABASE_URL is not set');
if (!serviceKey && !DRY_RUN) fail('SUPABASE_SERVICE_ROLE_KEY is not set');

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const artifacts = walk(path.join(ROOT, 'out', 'make'));
if (artifacts.length === 0) fail('no artifacts in out/make — run `npm run make` first');

console.log(`publishing v${version}${DRY_RUN ? ' (dry run)' : ''}`);

// ── macOS: Squirrel.Mac wants the .zip, and reads `url` out of latest.json ────
for (const arch of ['arm64', 'x64']) {
  const zip = artifacts.find(
    (f) => f.endsWith('.zip') && f.includes(`${path.sep}darwin${path.sep}`) && f.includes(arch),
  );
  if (!zip) continue;

  const objectPath = `darwin/${arch}/${path.basename(zip)}`;
  await upload(supabaseUrl, serviceKey, objectPath, fs.readFileSync(zip), 'application/zip');

  const feed = {
    version,
    url: `${supabaseUrl}/storage/v1/object/public/${BUCKET}/${objectPath}`,
    notes: '',
  };
  await upload(
    supabaseUrl,
    serviceKey,
    `darwin/${arch}/latest.json`,
    JSON.stringify(feed, null, 2),
    'application/json',
  );
}

// ── Windows: Squirrel.Windows reads RELEASES + the .nupkg it names ───────────
// RELEASES must go last: it is the manifest, so publishing it before the package
// it points at leaves a window where clients 404 mid-update.
const winArtifacts = artifacts.filter((f) => f.includes(`squirrel.windows${path.sep}`));
for (const arch of ['x64', 'arm64', 'ia32']) {
  const forArch = winArtifacts.filter((f) => f.includes(`${path.sep}${arch}${path.sep}`));
  if (forArch.length === 0) continue;

  const ordered = [
    ...forArch.filter((f) => path.basename(f) !== 'RELEASES'),
    ...forArch.filter((f) => path.basename(f) === 'RELEASES'),
  ];
  for (const file of ordered) {
    await upload(
      supabaseUrl,
      serviceKey,
      `win32/${arch}/${path.basename(file)}`,
      fs.readFileSync(file),
      'application/octet-stream',
    );
  }
}

console.log('done');
