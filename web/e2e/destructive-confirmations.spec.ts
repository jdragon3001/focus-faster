import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask, makeSubstep, makeLogEntry } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Destructive confirmations', () => {
  test('deleting a sub-step requires confirmation, traps focus, and closes on Escape', async ({ page }) => {
    const group = makeGroup();
    const task = makeTask({ title: 'Task with a sub-step' }, group.id);
    await mockSupabase(page, {
      data: {
        groups: [group],
        tasks: [task],
        substeps: [makeSubstep(task.id, { text: 'Buy milk' })],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await dashboard.selectTask('Task with a sub-step');

    const trigger = page.getByRole('button', { name: 'Delete sub-step: Buy milk' });
    await trigger.click();

    const dialog = dashboard.dialog();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Delete this sub-step?');

    const cancelButton = dialog.getByRole('button', { name: 'Cancel' });
    const confirmButton = dialog.getByRole('button', { name: 'Delete', exact: true });
    await expect(cancelButton).toBeFocused();

    // Tab wraps forward from the last focusable back to the first.
    await page.keyboard.press('Tab');
    await expect(confirmButton).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cancelButton).toBeFocused();

    // Shift+Tab wraps backward from the first focusable to the last.
    await page.keyboard.press('Shift+Tab');
    await expect(confirmButton).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await expect(page.getByText('Buy milk')).toBeVisible();
  });

  test('deleting a log entry requires confirmation and returns focus to the trigger', async ({ page }) => {
    const group = makeGroup();
    const task = makeTask({ title: 'Task with a log entry' }, group.id);
    await mockSupabase(page, {
      data: {
        groups: [group],
        tasks: [task],
        logEntries: [makeLogEntry(task.id, { transcript: 'Reviewed the pull request' })],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await dashboard.selectTask('Task with a log entry');
    await expect(page.getByText('Reviewed the pull request')).toBeVisible();

    const trigger = page.getByTitle('Delete');
    await trigger.click();

    const dialog = dashboard.dialog();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Delete this log entry?');

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await expect(page.getByText('Reviewed the pull request')).toBeVisible();

    await trigger.click();
    await dashboard.confirmDestructive();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByText('Reviewed the pull request')).not.toBeVisible();
  });
});
