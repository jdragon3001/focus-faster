import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask, generateTasks } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Task list', () => {
  test('renders tasks for the signed-in user', async ({ page }) => {
    const group = makeGroup();
    await mockSupabase(page, {
      data: {
        groups: [group],
        tasks: [
          makeTask({ title: 'Write the quarterly report' }, group.id),
          makeTask({ title: 'Refactor the billing module' }, group.id),
        ],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(dashboard.task('Write the quarterly report')).toBeVisible();
    await expect(dashboard.task('Refactor the billing module')).toBeVisible();
  });

  test('filters between Active and Done', async ({ page }) => {
    const group = makeGroup();
    await mockSupabase(page, {
      data: {
        groups: [group],
        tasks: [
          makeTask({ title: 'Active task one' }, group.id),
          makeTask({ title: 'Finished task one', ended_at: new Date().toISOString() }, group.id),
        ],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(dashboard.task('Active task one')).toBeVisible();
    await expect(dashboard.task('Finished task one')).not.toBeVisible();

    await dashboard.doneFilter().click();
    await expect(dashboard.task('Finished task one')).toBeVisible();
    await expect(dashboard.task('Active task one')).not.toBeVisible();

    await dashboard.activeFilter().click();
    await expect(dashboard.task('Active task one')).toBeVisible();
    await expect(dashboard.task('Finished task one')).not.toBeVisible();
  });

  test('searches tasks by title', async ({ page }) => {
    const group = makeGroup();
    await mockSupabase(page, {
      data: {
        groups: [group],
        tasks: [
          makeTask({ title: 'Deploy the pricing page' }, group.id),
          makeTask({ title: 'Write onboarding emails' }, group.id),
        ],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await expect(dashboard.task('Deploy the pricing page')).toBeVisible();

    await dashboard.searchInput().fill('pricing');

    await expect(dashboard.task('Deploy the pricing page')).toBeVisible();
    await expect(dashboard.task('Write onboarding emails')).not.toBeVisible();
  });

  test('shows Load more once totalCount exceeds the loaded page, and loads the next page', async ({ page }) => {
    const group = makeGroup();
    const tasks = generateTasks(65, group.id);
    await mockSupabase(page, { data: { groups: [group], tasks } });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    // Newest-created-first ordering: the first page of 50 is Task 65..Task 16.
    await expect(dashboard.task('Task 65')).toBeVisible();
    await expect(dashboard.task('Task 16')).toBeVisible();
    await expect(dashboard.task('Task 15')).not.toBeVisible();

    const loadMore = dashboard.loadMoreButton();
    await expect(loadMore).toHaveText('Load more (15 remaining)');

    await loadMore.click();

    await expect(dashboard.task('Task 1')).toBeVisible();
    await expect(loadMore).not.toBeVisible();
  });
});
