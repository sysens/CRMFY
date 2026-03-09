import { test, expect } from '@playwright/test';

// Note: These tests require authentication
// In a real scenario, you would set up test fixtures with auth cookies

test.describe('Dashboard', () => {
  test.skip('should display dashboard components when authenticated', async ({ page }) => {
    // This test is skipped as it requires authentication
    // In production, use playwright fixtures with auth setup

    await page.goto('/dashboard');

    await expect(page.getByRole('heading', { name: /dashboard/i })).toBeVisible();
    await expect(page.getByText(/statistika/i)).toBeVisible();
  });

  test('should redirect to login when not authenticated', async ({ page }) => {
    await page.goto('/dashboard');

    // Should redirect to login
    await expect(page).toHaveURL(/login/);
  });

  test('should redirect to login when analytics is opened without authentication', async ({ page }) => {
    await page.goto('/analytics');
    await expect(page).toHaveURL(/login/);
  });

  test('should redirect to login when tasks is opened without authentication', async ({ page }) => {
    await page.goto('/tasks');
    await expect(page).toHaveURL(/login/);
  });
});

test.describe('Dashboard Navigation', () => {
  test.skip('should navigate to contacts from dashboard', async ({ page }) => {
    await page.goto('/dashboard');

    await page.getByRole('link', { name: /kontaktlar/i }).click();

    await expect(page).toHaveURL(/contacts/);
  });

  test.skip('should navigate to deals from dashboard', async ({ page }) => {
    await page.goto('/dashboard');

    await page.getByRole('link', { name: /bitimlar/i }).click();

    await expect(page).toHaveURL(/deals/);
  });
});
