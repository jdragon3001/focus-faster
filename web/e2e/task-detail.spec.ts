import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask, makeSubstep } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Task detail', () => {
  test('completing and reopening a task moves it between the Active and Done filters', async ({ page }) => {
    const group = makeGroup();
    const task = makeTask({ title: 'Ship the feature' }, group.id);
    await mockSupabase(page, { data: { groups: [group], tasks: [task] } });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await dashboard.selectTask('Ship the feature');

    await dashboard.markCompleteButton().click();

    await dashboard.doneFilter().click();
    await expect(dashboard.task('Ship the feature')).toBeVisible();

    await dashboard.reopenButton().click();

    await dashboard.activeFilter().click();
    await expect(dashboard.task('Ship the feature')).toBeVisible();

    await dashboard.doneFilter().click();
    await expect(dashboard.task('Ship the feature')).not.toBeVisible();
  });

  test('substeps render in sort order and a completion toggle persists across reload', async ({ page }) => {
    const group = makeGroup();
    const task = makeTask({ title: 'Launch checklist' }, group.id);
    await mockSupabase(page, {
      data: {
        groups: [group],
        tasks: [task],
        // Seeded out of sort order, so the assertion below only passes if the
        // app actually sorts by sort_order instead of preserving insert order.
        substeps: [
          makeSubstep(task.id, { text: 'Write docs', sort_order: 3000 }),
          makeSubstep(task.id, { text: 'Design API', sort_order: 1000 }),
          makeSubstep(task.id, { text: 'Implement API', sort_order: 2000 }),
        ],
      },
    });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await dashboard.selectTask('Launch checklist');

    const steps = page.locator('span.cursor-text');
    await expect(steps).toHaveText(['Design API', 'Implement API', 'Write docs']);

    await dashboard.substepCheckbox('Design API').click();
    await expect(dashboard.substepText('Design API')).toHaveClass(/line-through/);
    // Completed steps sort after incomplete ones.
    await expect(steps).toHaveText(['Implement API', 'Write docs', 'Design API']);

    await page.reload();
    await dashboard.selectTask('Launch checklist');

    await expect(steps).toHaveText(['Implement API', 'Write docs', 'Design API']);
    await expect(dashboard.substepText('Design API')).toHaveClass(/line-through/);
  });
});
