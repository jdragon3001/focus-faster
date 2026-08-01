/**
 * Build the Electron app for E2E testing.
 *
 * Replicates what Electron Forge's Vite plugin does:
 * 1. Builds main process → .vite/build/main.js
 * 2. Builds preload     → .vite/build/preload.js
 * 3. Builds renderers   → .vite/renderer/{name}/
 *
 * The Forge globals (OVERLAY_WINDOW_VITE_DEV_SERVER_URL, etc.) are set
 * to their "packaged" values (no dev server, load from file).
 */

import { build } from 'vite';
import { builtinModules } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// Ensure output directories exist
fs.mkdirSync(path.join(root, '.vite', 'build'), { recursive: true });

const nodeExternals = builtinModules.flatMap((m) => [m, `node:${m}`]);

console.log('[build-e2e] Building main process...');
await build({
  root,
  configFile: false,
  build: {
    outDir: '.vite/build',
    emptyOutDir: false,
    lib: {
      entry: 'electron/main.ts',
      formats: ['cjs'],
      fileName: () => 'main.js',
    },
    rollupOptions: {
      external: [
        'electron',
        'better-sqlite3',
        'electron-squirrel-startup',
        'dotenv',
        'openai',
        '@anthropic-ai/sdk',
        ...nodeExternals,
      ],
    },
    minify: false,
    sourcemap: true,
  },
  define: {
    OVERLAY_WINDOW_VITE_DEV_SERVER_URL: 'undefined',
    OVERLAY_WINDOW_VITE_NAME: JSON.stringify('overlay_window'),
    APP_WINDOW_VITE_DEV_SERVER_URL: 'undefined',
    APP_WINDOW_VITE_NAME: JSON.stringify('app_window'),
    PILL_WINDOW_VITE_DEV_SERVER_URL: 'undefined',
    PILL_WINDOW_VITE_NAME: JSON.stringify('pill_window'),
  },
});

console.log('[build-e2e] Building preload...');
await build({
  root,
  configFile: false,
  build: {
    outDir: '.vite/build',
    emptyOutDir: false,
    lib: {
      entry: 'electron/preload.ts',
      formats: ['cjs'],
      fileName: () => 'preload.js',
    },
    rollupOptions: {
      external: ['electron', ...nodeExternals],
    },
    minify: false,
    sourcemap: true,
  },
});

console.log('[build-e2e] Building overlay renderer...');
await build({
  root: path.join(root, 'src/overlay'),
  configFile: false,
  // Assets must be referenced relatively: the packaged app loads index.html
  // over file://, where an absolute /assets/ path resolves to the filesystem
  // root and 404s, leaving #root empty. Forge's Vite plugin sets this for real
  // builds; replicating it here is the whole point of this script.
  base: './',
  build: {
    outDir: path.join(root, '.vite/renderer/overlay_window'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@shared': path.join(root, 'src/shared'),
      '@lib': path.join(root, 'src/lib'),
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
});

console.log('[build-e2e] Building app renderer...');
await build({
  root: path.join(root, 'src/app'),
  configFile: false,
  // Assets must be referenced relatively: the packaged app loads index.html
  // over file://, where an absolute /assets/ path resolves to the filesystem
  // root and 404s, leaving #root empty. Forge's Vite plugin sets this for real
  // builds; replicating it here is the whole point of this script.
  base: './',
  build: {
    outDir: path.join(root, '.vite/renderer/app_window'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@shared': path.join(root, 'src/shared'),
      '@lib': path.join(root, 'src/lib'),
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
});

console.log('[build-e2e] Building pill renderer...');
await build({
  root: path.join(root, 'src/pill'),
  configFile: false,
  // Assets must be referenced relatively: the packaged app loads index.html
  // over file://, where an absolute /assets/ path resolves to the filesystem
  // root and 404s, leaving #root empty. Forge's Vite plugin sets this for real
  // builds; replicating it here is the whole point of this script.
  base: './',
  build: {
    outDir: path.join(root, '.vite/renderer/pill_window'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@shared': path.join(root, 'src/shared'),
      '@lib': path.join(root, 'src/lib'),
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
});

console.log('[build-e2e] Build complete.');
