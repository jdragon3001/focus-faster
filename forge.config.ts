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

const config: ForgeConfig = {
  packagerConfig: {
    icon: './assets/icon',
    appBundleId: 'com.focusfaster.app.desktop',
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
      // Ad-hoc sign the app so macOS TCC properly associates Helper processes
      // with the main bundle for microphone/camera permission dialogs
      if (process.platform === 'darwin') {
        for (const outputPath of packageResult.outputPaths) {
          const appPath = path.join(outputPath, 'Focus.app');
          if (fs.existsSync(appPath)) {
            console.log(`[sign] Ad-hoc signing ${appPath}`);
            execSync(`codesign --deep --force --sign - "${appPath}"`, { stdio: 'inherit' });
          }
        }
      }
    },
  },
  rebuildConfig: {},
  makers: [
    new MakerSquirrel({}),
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
