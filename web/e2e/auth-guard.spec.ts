import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';

test.describe('Auth guard', () => {
  test('visiting /app while signed out redirects to /login', async ({ page }) => {
    await mockSupabase(page, { signedIn: false });
    await page.goto('/app');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Focus' })).toBeVisible();
  });

  test('visiting /app while signed in renders the dashboard', async ({ page }) => {
    await mockSupabase(page, { signedIn: true });
    await page.goto('/app');
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByPlaceholder('Search tasks...')).toBeVisible();
  });

  test('visiting /login while already signed in redirects to /app without flashing the login form', async ({ page }) => {
    await mockSupabase(page, { signedIn: true });

    // If the login form ever rendered even for a single frame before the
    // redirect, this would catch it — the assertion below fails the instant
    // the email input becomes visible, however briefly.
    let loginFormAppeared = false;
    await page.exposeFunction('__reportLoginFormSeen', () => {
      loginFormAppeared = true;
    });
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (document.getElementById('login-email')) {
          (window as unknown as { __reportLoginFormSeen: () => void }).__reportLoginFormSeen();
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });

    await page.goto('/login');
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByPlaceholder('Search tasks...')).toBeVisible();
    expect(loginFormAppeared).toBe(false);
  });
});
