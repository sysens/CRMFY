import { test, expect } from '@playwright/test';

// Note: These tests require authentication
// You should set up a test user and auth fixtures for real E2E testing

test.describe('Contacts Page', () => {
  test('should redirect to login when not authenticated', async ({ page }) => {
    await page.goto('/contacts');

    // Should redirect to login
    await expect(page).toHaveURL(/login/);
  });
});

test.describe('Contacts CRUD Operations', () => {
  // These tests are skipped as they require authentication
  // Set up playwright fixtures with auth cookies for production testing

  test.skip('should display contacts list', async ({ page }) => {
    await page.goto('/contacts');

    await expect(page.getByRole('heading', { name: /kontaktlar/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /yangi/i })).toBeVisible();
  });

  test.skip('should open create contact modal', async ({ page }) => {
    await page.goto('/contacts');

    await page.getByRole('button', { name: /yangi/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByLabel(/ism/i)).toBeVisible();
    await expect(page.getByLabel(/telefon/i)).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
  });

  test.skip('should create a new contact', async ({ page }) => {
    await page.goto('/contacts');

    await page.getByRole('button', { name: /yangi/i }).click();

    const testName = `Test Contact ${Date.now()}`;
    await page.getByLabel(/ism/i).fill(testName);
    await page.getByLabel(/telefon/i).fill('+998901234567');
    await page.getByLabel(/email/i).fill(`test${Date.now()}@example.com`);

    await page.getByRole('button', { name: /saqlash/i }).click();

    // Should show success message
    await expect(page.getByText(/yaratildi/i)).toBeVisible({ timeout: 10000 });
  });

  test.skip('should search contacts', async ({ page }) => {
    await page.goto('/contacts');

    await page.getByPlaceholder(/qidiring/i).fill('test');

    // Wait for search results
    await page.waitForTimeout(500);

    // Should filter results
    await expect(page.locator('[data-testid="contact-row"]')).toBeVisible();
  });

  test.skip('should edit a contact', async ({ page }) => {
    await page.goto('/contacts');

    // Click on first contact
    await page.locator('[data-testid="contact-row"]').first().click();

    // Edit button
    await page.getByRole('button', { name: /tahrirlash/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
