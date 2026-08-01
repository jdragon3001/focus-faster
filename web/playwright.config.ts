import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }], ['junit', { outputFile: 'e2e-results/junit.xml' }]],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: {
      // Lets the voice-logging spec grant microphone access and record real
      // (silent, synthetic) audio through MediaRecorder without touching
      // actual hardware — never affects specs that don't request the mic.
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    // A production build+preview, not `vite dev`: React.StrictMode
    // double-invokes effects in development only, which was firing every
    // store fetch (fetchTasks, fetchGroups, ...) twice and racing the
    // pagination test's "Load more" fetch against a redundant page-1 refetch.
    // Building also exercises the real deploy path this suite is meant to
    // guard. The "No site URL resolved" warning during build is expected
    // (VITE_SITE_URL is unset locally) and does not fail the build.
    // Port 4173 (vite preview's default), deliberately NOT 5173: the web dev
    // server and the Electron app's renderers both use 5173+. With
    // reuseExistingServer on, a lingering dev/preview server on 5173 got reused
    // and the whole suite silently ran against a stale build.
    command: 'npm run build && npm run preview -- --port 4173',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
  },
});
