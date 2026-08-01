/**
 * Renderer-level (real DOM) E2E tests for the Focus Electron app's main log
 * window.
 *
 * Unlike app.test.ts / flows.test.ts, these tests click buttons, fill inputs,
 * and read text out of the actual React tree — they never call an IPC
 * handler to make an assertion (only to seed data and stub the native
 * confirm dialog). Each test launches a fresh Electron app instance.
 *
 * Prerequisites: run `npm run test:build` before executing these tests.
 */

import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import path from 'path';
import fs from 'fs';

const mainPath = path.resolve(__dirname, '../../.vite/build/main.js');

// Prefix used for every task/group these tests create, so cleanup can find
// them precisely and never touches data left behind by other test files —
// the app's userData dir (and therefore its SQLite db) is NOT reset between
// launches, so hygiene here is what keeps 3 consecutive runs deterministic.
const MARKER = 'E2E-RENDERER';

function uniqueTitle(label: string): string {
  return `${MARKER} ${label} ${Math.random().toString(36).slice(2, 9)}`;
}

// ---------------------------------------------------------------------------
// IPC helper (same pattern as tests/e2e/flows.test.ts) — used only for
// seeding/cleanup, never for assertions.
// ---------------------------------------------------------------------------

async function invokeIpc(
  app: ElectronApplication,
  channel: string,
  ...channelArgs: unknown[]
): Promise<unknown> {
  return app.evaluate(
    async ({ ipcMain }, [ch, ...args]) => {
      const handler = (ipcMain as any)._invokeHandlers?.get(ch);
      if (!handler) throw new Error(`No handler for channel: ${ch}`);
      return handler({ sender: {} }, ...args);
    },
    [channel, ...channelArgs]
  );
}

// ---------------------------------------------------------------------------
// Native dialog stub — 'confirm-destructive' calls dialog.showMessageBox in
// the main process, which would otherwise hang the test run. `response`
// mirrors the real dialog: 0 = confirm (first button), 1 = cancel.
// ---------------------------------------------------------------------------

async function stubDialog(app: ElectronApplication, response: 0 | 1): Promise<void> {
  await app.evaluate(({ dialog }, resp) => {
    (dialog as any).showMessageBox = async () => {
      const g = globalThis as unknown as { __e2eDialogCalls?: number };
      g.__e2eDialogCalls = (g.__e2eDialogCalls ?? 0) + 1;
      return { response: resp, checkboxChecked: false };
    };
  }, response);
}

async function getDialogCallCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    () => (globalThis as unknown as { __e2eDialogCalls?: number }).__e2eDialogCalls ?? 0
  );
}

// ---------------------------------------------------------------------------
// Window selection — the app has three windows (overlay, main log, pill).
// Select deliberately by matching the renderer bundle in the URL rather than
// relying on window creation order.
// ---------------------------------------------------------------------------

async function getWindowByUrlFragment(app: ElectronApplication, fragment: string): Promise<Page> {
  await expect
    .poll(() => app.windows().some((w) => w.url().includes(fragment)), {
      timeout: 10000,
      message: `no window with URL containing "${fragment}" appeared`,
    })
    .toBe(true);
  const page = app.windows().find((w) => w.url().includes(fragment))!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function getMainWindow(app: ElectronApplication): Promise<Page> {
  return getWindowByUrlFragment(app, 'app_window');
}

// ---------------------------------------------------------------------------
// Rail scoping — the rail (task list) and the detail panel are both always
// on screen at once, and a task's title is rendered in both places whenever
// it happens to be selected (which it usually is, since the app auto-selects
// a task whenever one exists). An unscoped text match on a task title is
// therefore ambiguous; scope rail lookups to the rail's container (the .w-60
// sidebar in App.tsx) and use getByRole('heading', ...) for the detail panel.
// ---------------------------------------------------------------------------

function railTaskText(page: Page, title: string) {
  return page.locator('.w-60').getByText(title, { exact: true });
}

// ---------------------------------------------------------------------------
// Launch + cleanup
// ---------------------------------------------------------------------------

async function launchApp(): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: [mainPath],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
  });
  await app.firstWindow();
  // Give the main process time to finish wiring up IPC handlers, the DB and
  // all three renderer windows — mirrors the established convention in
  // tests/e2e/flows.test.ts.
  await new Promise((r) => setTimeout(r, 1500));
  return app;
}

async function cleanupMarkedData(app: ElectronApplication): Promise<void> {
  const tasks = (await invokeIpc(app, 'get-tasks', null)) as { id: string; title: string }[];
  for (const t of tasks) {
    if (t.title.startsWith(MARKER)) await invokeIpc(app, 'delete-task', t.id);
  }
  const groups = (await invokeIpc(app, 'get-groups')) as {
    id: string;
    name: string;
    is_default: boolean;
  }[];
  for (const g of groups) {
    if (!g.is_default && g.name.startsWith(MARKER)) await invokeIpc(app, 'delete-group', g.id);
  }
}

test.beforeAll(() => {
  if (!fs.existsSync(mainPath)) {
    throw new Error(
      'E2E build not found at .vite/build/main.js. Run `npm run test:build` first.'
    );
  }
});

let app: ElectronApplication;

test.afterEach(async () => {
  if (app) {
    await cleanupMarkedData(app).catch(() => {});
    await app.close().catch(() => {});
  }
});

// ===========================================================================
// 1. Basic render
// ===========================================================================

test('main window renders: task rail and detail panel are visible', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const title = uniqueTitle('render check');
  await invokeIpc(app, 'create-task', title);

  const page = await getMainWindow(app);

  // Rail
  await expect(page.getByPlaceholder('Search...')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Type', exact: true })).toBeVisible();

  // Detail panel — auto-selects the only task
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
});

// ===========================================================================
// 2. Create a task through the UI
// ===========================================================================

test('creating a task through the UI adds it to the rail', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const page = await getMainWindow(app);
  const title = uniqueTitle('created via ui');

  await page.getByRole('button', { name: 'Type', exact: true }).click();
  const input = page.getByPlaceholder('New task...');
  await input.fill(title);
  await input.press('Enter');

  await expect(railTaskText(page, title)).toBeVisible();
});

// ===========================================================================
// 3. Select a task — detail panel shows its title
// ===========================================================================

test('selecting a task in the rail shows its title in the detail panel', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const titleA = uniqueTitle('task a');
  const titleB = uniqueTitle('task b');
  await invokeIpc(app, 'create-task', titleA);
  await invokeIpc(app, 'create-task', titleB);

  const page = await getMainWindow(app);

  await railTaskText(page, titleB).click();
  await expect(page.getByRole('heading', { name: titleB, level: 1 })).toBeVisible();

  await railTaskText(page, titleA).click();
  await expect(page.getByRole('heading', { name: titleA, level: 1 })).toBeVisible();
});

// ===========================================================================
// 4. Toggle complete via context menu — moves between active/completed
// ===========================================================================

test('marking a task done through its context menu moves it from Active to Done', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const title = uniqueTitle('toggle complete');
  await invokeIpc(app, 'create-task', title);

  const page = await getMainWindow(app);
  const row = railTaskText(page, title);
  await expect(row).toBeVisible();

  await row.click({ button: 'right' });
  await page.getByRole('button', { name: 'Mark as Done', exact: true }).click();

  // Gone from the Active view
  await expect(railTaskText(page, title)).toHaveCount(0);

  // Present in the Done view
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(railTaskText(page, title)).toBeVisible();
});

// ===========================================================================
// 5. Delete a single task via context menu — cancel keeps it, confirm removes it
// ===========================================================================

test('deleting a task via context menu asks for confirmation (cancel keeps it, confirm removes it)', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const title = uniqueTitle('delete single');
  await invokeIpc(app, 'create-task', title);

  const page = await getMainWindow(app);
  const row = railTaskText(page, title);
  await expect(row).toBeVisible();

  // --- Cancel branch ---
  await stubDialog(app, 1);
  const beforeCancel = await getDialogCallCount(app);
  await row.click({ button: 'right' });
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  expect(await getDialogCallCount(app)).toBe(beforeCancel + 1);
  await expect(row).toBeVisible();

  // --- Confirm branch ---
  await stubDialog(app, 0);
  const beforeConfirm = await getDialogCallCount(app);
  await row.click({ button: 'right' });
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  expect(await getDialogCallCount(app)).toBe(beforeConfirm + 1);
  await expect(railTaskText(page, title)).toHaveCount(0);
});

// ===========================================================================
// 6. Bulk delete selected tasks — cancel keeps them, confirm removes them
// ===========================================================================

test('bulk-deleting selected tasks asks for confirmation (cancel keeps them, confirm removes them)', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const titleA = uniqueTitle('bulk a');
  const titleB = uniqueTitle('bulk b');
  await invokeIpc(app, 'create-task', titleA);
  await invokeIpc(app, 'create-task', titleB);

  const page = await getMainWindow(app);

  // A plain click, deliberately: the decorative status icon stacked over the
  // checkbox now carries pointer-events-none, so a real user's click lands.
  // If this ever needs force:true again, the hit-testing bug has regressed.
  const selectTask = async (title: string) => {
    const row = railTaskText(page, title).locator('xpath=ancestor::button[1]');
    await row.getByRole('checkbox').click();
  };
  await selectTask(titleA);
  await selectTask(titleB);

  const deleteSelected = page.getByRole('button', { name: /^Delete Selected \(\d+\)$/ });
  await expect(deleteSelected).toBeVisible();

  // --- Cancel branch ---
  await stubDialog(app, 1);
  const beforeCancel = await getDialogCallCount(app);
  await deleteSelected.click();

  expect(await getDialogCallCount(app)).toBe(beforeCancel + 1);
  await expect(railTaskText(page, titleA)).toBeVisible();
  await expect(railTaskText(page, titleB)).toBeVisible();

  // --- Confirm branch ---
  await stubDialog(app, 0);
  const beforeConfirm = await getDialogCallCount(app);
  await deleteSelected.click();

  expect(await getDialogCallCount(app)).toBe(beforeConfirm + 1);
  await expect(railTaskText(page, titleA)).toHaveCount(0);
  await expect(railTaskText(page, titleB)).toHaveCount(0);
});

// ===========================================================================
// 7. Delete all visible — confirm requested, cancel is a no-op
// ===========================================================================

test('"Delete All" visible tasks asks for confirmation and cancelling is a no-op', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const titleA = uniqueTitle('all a');
  const titleB = uniqueTitle('all b');
  await invokeIpc(app, 'create-task', titleA);
  await invokeIpc(app, 'create-task', titleB);

  const page = await getMainWindow(app);

  // The bulk bar (and "Delete All") only renders once at least one task is
  // selected — selecting one is enough, "Delete All" targets every visible
  // task regardless of selection. Force-click: see the note in the bulk
  // delete test above about the status-icon sibling intercepting the point.
  const row = railTaskText(page, titleA).locator('xpath=ancestor::button[1]');
  await row.getByRole('checkbox').click();

  const deleteAll = page.getByRole('button', { name: 'Delete All', exact: true });
  await expect(deleteAll).toBeVisible();

  await stubDialog(app, 1);
  const before = await getDialogCallCount(app);
  await deleteAll.click();

  expect(await getDialogCallCount(app)).toBe(before + 1);
  await expect(railTaskText(page, titleA)).toBeVisible();
  await expect(railTaskText(page, titleB)).toBeVisible();
});

// ===========================================================================
// 8. Group delete from the group dropdown — group disappears, tasks survive
// ===========================================================================

test('deleting a group from the group dropdown asks for confirmation and deletes its tasks with it', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const groupName = uniqueTitle('group');
  const group = (await invokeIpc(app, 'create-group', groupName)) as { id: string };
  const titleA = uniqueTitle('grouped a');
  const titleB = uniqueTitle('grouped b');
  await invokeIpc(app, 'create-task', titleA, group.id);
  await invokeIpc(app, 'create-task', titleB, group.id);

  const page = await getMainWindow(app);

  // Tasks are visible under "All Tasks" before the group is touched
  await expect(railTaskText(page, titleA)).toBeVisible();
  await expect(railTaskText(page, titleB)).toBeVisible();

  // Open the group dropdown (top-left of the rail — shows "All Tasks" while
  // no group is active).
  await page.getByRole('button', { name: 'All Tasks', exact: true }).click();

  const groupNameButton = page.getByRole('button', { name: groupName, exact: true });
  await expect(groupNameButton).toBeVisible();
  const groupItem = groupNameButton.locator('xpath=..');
  const deleteGroupButton = groupItem.locator('button[title="Delete group"]');

  await stubDialog(app, 0);
  const before = await getDialogCallCount(app);
  await deleteGroupButton.click();

  expect(await getDialogCallCount(app)).toBe(before + 1);
  await expect(groupNameButton).toHaveCount(0);

  // Deleting a group deletes everything in it.
  await expect(railTaskText(page, titleA)).toHaveCount(0);
  await expect(railTaskText(page, titleB)).toHaveCount(0);
});

test('cancelling the group-delete confirmation leaves the group and its tasks alone', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const groupName = uniqueTitle('group');
  const group = (await invokeIpc(app, 'create-group', groupName)) as { id: string };
  const title = uniqueTitle('kept');
  await invokeIpc(app, 'create-task', title, group.id);

  const page = await getMainWindow(app);
  await expect(railTaskText(page, title)).toBeVisible();

  await page.getByRole('button', { name: 'All Tasks', exact: true }).click();
  const groupNameButton = page.getByRole('button', { name: groupName, exact: true });
  await expect(groupNameButton).toBeVisible();
  const deleteGroupButton = groupNameButton.locator('xpath=..').locator('button[title="Delete group"]');

  // response: 1 is Cancel — nothing may be destroyed.
  await stubDialog(app, 1);
  await deleteGroupButton.click();

  await expect(groupNameButton).toBeVisible();
  await expect(railTaskText(page, title)).toBeVisible();
});

// ===========================================================================
// 9. Settings screen renders its groups list
// ===========================================================================

test('Settings screen opens and renders the groups list', async () => {
  app = await launchApp();
  await cleanupMarkedData(app);

  const groupName = uniqueTitle('settings group');
  await invokeIpc(app, 'create-group', groupName);

  const page = await getMainWindow(app);

  await page.getByTitle('Settings').click();

  const heading = page.getByRole('heading', { name: 'Settings', level: 1 });
  await expect(heading).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Groups', level: 3 })).toBeVisible();
  // The default group's label renders as "General" + a nested "(default)"
  // suffix span, so its own element text is "General(default)" — not an
  // exact match for "General" alone.
  await expect(page.getByText('General')).toBeVisible();
  await expect(page.getByText(groupName, { exact: true })).toBeVisible();

  // Close via the button next to the "Settings" heading (the rail also has
  // an unrelated "Done" tab button, so anchor off the heading instead of
  // matching on text alone).
  await heading.locator('xpath=following-sibling::button').click();
  await expect(heading).toHaveCount(0);
});
