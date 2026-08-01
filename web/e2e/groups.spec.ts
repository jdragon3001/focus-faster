import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Groups', () => {
  test('the group switcher refilters the task list', async ({ page }) => {
    const personal = makeGroup({ name: 'Personal' });
    const work = makeGroup({ name: 'Work', is_default: false });
    await mockSupabase(page, {
      data: {
        groups: [personal, work],
        tasks: [
          makeTask({ title: 'Buy groceries' }, personal.id),
          makeTask({ title: 'Ship the release' }, work.id),
        ],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(dashboard.task('Buy groceries')).toBeVisible();
    await expect(dashboard.task('Ship the release')).toBeVisible();

    await dashboard.selectGroup('Work');
    await expect(dashboard.task('Ship the release')).toBeVisible();
    await expect(dashboard.task('Buy groceries')).not.toBeVisible();

    await dashboard.selectAllTasks();
    await expect(dashboard.task('Buy groceries')).toBeVisible();
    await expect(dashboard.task('Ship the release')).toBeVisible();
  });

  test('deleting a group requires confirmation and deletes its tasks with it', async ({ page }) => {
    const personal = makeGroup({ name: 'Personal' });
    const work = makeGroup({ name: 'Work', is_default: false });
    const mock = await mockSupabase(page, {
      data: {
        groups: [personal, work],
        tasks: [makeTask({ title: 'Ship the release' }, work.id)],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(dashboard.task('Ship the release')).toBeVisible();

    await dashboard.deleteGroupViaMenu('Work');
    await expect(dashboard.dialog()).toBeVisible();
    await expect(dashboard.dialog()).toContainText('Delete "Work"?');

    // The dialog has to state the real cost — this destroys voice recordings.
    await expect(dashboard.dialog()).toContainText('permanently deletes');
    await expect(dashboard.dialog()).toContainText('cannot be undone');

    await dashboard.confirmDestructive();
    await expect(dashboard.dialog()).not.toBeVisible();
    await expect(dashboard.groupRow('Work')).not.toBeVisible();

    // Gone with the group, via ON DELETE CASCADE — no reassignment, no RPC.
    await expect(dashboard.task('Ship the release')).not.toBeVisible();
    expect(mock.rpcCalls).toHaveLength(0);
  });

  test('cancelling the confirmation leaves the group and its tasks alone', async ({ page }) => {
    const personal = makeGroup({ name: 'Personal' });
    const work = makeGroup({ name: 'Work', is_default: false });
    await mockSupabase(page, {
      data: {
        groups: [personal, work],
        tasks: [makeTask({ title: 'Ship the release' }, work.id)],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.deleteGroupViaMenu('Work');
    await expect(dashboard.dialog()).toBeVisible();
    await dashboard.cancelDestructive();

    await expect(dashboard.dialog()).not.toBeVisible();
    await expect(dashboard.task('Ship the release')).toBeVisible();
  });
});
