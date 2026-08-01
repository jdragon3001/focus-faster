import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Task CRUD', () => {
  test('creates a task', async ({ page }) => {
    const group = makeGroup();
    await mockSupabase(page, { data: { groups: [group], tasks: [] } });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.createTask('Ship the release notes');

    await expect(dashboard.task('Ship the release notes')).toBeVisible();
    await expect(page.getByText('Created "Ship the release notes"')).toBeVisible();
  });

  test('deletes a task: confirmation dialog appears, Escape and Cancel both abort, Confirm deletes', async ({ page }) => {
    const group = makeGroup();
    await mockSupabase(page, {
      data: { groups: [group], tasks: [makeTask({ title: 'Task to delete' }, group.id)] },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(dashboard.task('Task to delete')).toBeVisible();

    await dashboard.deleteTaskViaMenu('Task to delete');
    await expect(dashboard.dialog()).toBeVisible();
    await expect(dashboard.dialog()).toContainText('Delete "Task to delete"?');

    await page.keyboard.press('Escape');
    await expect(dashboard.dialog()).not.toBeVisible();
    await expect(dashboard.task('Task to delete')).toBeVisible();

    await dashboard.deleteTaskViaMenu('Task to delete');
    await dashboard.cancelDestructive();
    await expect(dashboard.dialog()).not.toBeVisible();
    await expect(dashboard.task('Task to delete')).toBeVisible();

    await dashboard.deleteTaskViaMenu('Task to delete');
    await dashboard.confirmDestructive();

    await expect(dashboard.dialog()).not.toBeVisible();
    await expect(dashboard.task('Task to delete')).not.toBeVisible();
  });
});
