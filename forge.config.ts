// Signing credentials live in the root .env. Without this the vars below are
// always undefined here and every build silently falls back to ad-hoc signing.
import 'dotenv/config';
import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';
import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';

// Copy a node_modules package (and its transitive deps) into the packaged app
function copyModuleRecursive(srcRoot: string, destRoot: string, moduleName: string) {
  const src = path.join(srcRoot, 'node_modules', moduleName);
  const dest = path.join(destRoot, 'node_modules', moduleName);
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, dest, { recursive: true });
}

// Real signing only happens when credentials are present, so `npm start` and
// local `npm run make` still work on a machine with no certificates. CI/release
// builds set these; see README "Releasing".
const APPLE_IDENTITY = process.env.APPLE_SIGNING_IDENTITY;
const APPLE_ID = process.env.APPLE_ID;
const APPLE_PASSWORD = process.env.APPLE_APP_SPECIFIC_PASSWORD;
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID;

const canSignMac = Boolean(APPLE_IDENTITY);
const canNotarize = Boolean(APPLE_ID && APPLE_PASSWORD && APPLE_TEAM_ID);

// macOS ships as two per-arch builds, not one universal binary. `--arch=universal`
// fails to stitch: better-sqlite3 carries a `bin/darwin-x64-*` prebuild that has
// no arm64 counterpart, so @electron/universal sees mismatched mach-o counts and
// aborts. Per-arch is also what the updater already expects — the feed is keyed
// on `darwin/<arch>/latest.json` (see electron/updater.ts) — and it gives users a
// ~110MB download instead of ~225MB. Build both with `npm run make:mac`.

const config: ForgeConfig = {
  packagerConfig: {
    icon: './assets/icon',
    appBundleId: 'com.focusfaster.app.desktop',
    ...(canSignMac && {
      osxSign: {
        identity: APPLE_IDENTITY,
        optionsForFile: () => ({
          hardenedRuntime: true,
          entitlements: 'build/entitlements.mac.plist',
          entitlementsInherit: 'build/entitlements.mac.inherit.plist',
        }),
      },
    }),
    ...(canNotarize && {
      osxNotarize: {
        appleId: APPLE_ID!,
        appleIdPassword: APPLE_PASSWORD!,
        teamId: APPLE_TEAM_ID!,
      },
    }),
    asar: {
      unpack: '**/{better-sqlite3,bindings,file-uri-to-path,prebuild-install}/**/*.node',
    },
    extendInfo: {
      NSMicrophoneUsageDescription: 'Focus needs microphone access to record voice logs.',
      CFBundleURLTypes: [{
        CFBundleURLSchemes: ['focus-app'],
        CFBundleURLName: 'com.focusfaster.app.desktop.auth',
      }],
    },
  },
  hooks: {
    packageAfterCopy: async (_config, buildPath) => {
      // The Vite plugin externalizes these — copy them into the packaged app
      const projectRoot = process.cwd();
      const nativeModules = [
        'better-sqlite3',
        'bindings',
        'file-uri-to-path',
        'prebuild-install',
      ];
      for (const mod of nativeModules) {
        copyModuleRecursive(projectRoot, buildPath, mod);
      }
    },
    postPackage: async (_config, packageResult) => {
      // Dev-only fallback: ad-hoc signing makes macOS TCC attribute the
      // microphone prompt to the main bundle rather than a Helper process.
      // Skipped when a real identity is configured — osxSign has already signed
      // properly by this point, and re-signing ad-hoc would destroy that
      // signature and fail notarization.
      if (process.platform !== 'darwin' || canSignMac) return;

      for (const outputPath of packageResult.outputPaths) {
        const appPath = path.join(outputPath, 'Focus.app');
        if (fs.existsSync(appPath)) {
          console.log(`[sign] Ad-hoc signing (development build) ${appPath}`);
          execSync(`codesign --deep --force --sign - "${appPath}"`, { stdio: 'inherit' });
        }
      }
    },
  },
  rebuildConfig: {},
  makers: [
    // Windows signing is handled by DigiCert tooling via these env vars; without
    // them the installer is produced unsigned for local testing.
    new MakerSquirrel({
      ...(process.env.WINDOWS_CERTIFICATE_FILE && {
        certificateFile: process.env.WINDOWS_CERTIFICATE_FILE,
        certificatePassword: process.env.WINDOWS_CERTIFICATE_PASSWORD,
      }),
    }),
    new MakerZIP({}, ['darwin']),
    new MakerDMG({}),
    new MakerRpm({}),
    new MakerDeb({}),
  ],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new VitePlugin({
      build: [
        {
          entry: 'electron/main.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'electron/preload.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'overlay_window',
          config: 'vite.renderer.overlay.config.ts',
        },
        {
          name: 'app_window',
          config: 'vite.renderer.app.config.ts',
        },
        {
          name: 'pill_window',
          config: 'vite.renderer.pill.config.ts',
        },
      ],
    }),
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: false,
    }),
  ],
};

export default config;
