import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Error handling', () => {
  test('a failed tasks fetch surfaces an error toast instead of hanging on the loading spinner', async ({ page }) => {
    const group = makeGroup();
    await mockSupabase(page, {
      data: { groups: [group], tasks: [makeTask({ title: 'Should not load' }, group.id)] },
    });
    // Registered after mockSupabase, so it wins over the generic REST handler
    // for this one path (Playwright tries the most-recently-added route first).
    await page.route('**/rest/v1/tasks?*', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) }),
    );

    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    // Dev-mode double-effects (and the search-debounce refetch) can fire more
    // than one identical toast — asserting on the first is enough to prove
    // the error path surfaces one at all.
    await expect(page.getByText('Could not load your tasks. Please try again.').first()).toBeVisible();
    await expect(page.getByText('Loading...')).not.toBeVisible();
  });
});
