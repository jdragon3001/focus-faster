import { test, expect } from '@playwright/test';

test.describe('Landing page', () => {
  test('renders the marketing page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: /Log your work with your voice/i })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  });

  // App Store submission requires these to resolve — a 404 here blocks the review.
  test('Privacy footer link navigates to the privacy policy', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
  });

  test('Terms footer link navigates to the terms of service', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Terms' }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
  });

  test('legal pages link back to the marketing page', async ({ page }) => {
    await page.goto('/privacy');
    await page.getByRole('link', { name: /Back to Focus/i }).click();
    await expect(page).toHaveURL('/');
  });
});
