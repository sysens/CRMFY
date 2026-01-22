import { test, expect } from '@playwright/test';

test.describe('Authentication Flow', () => {
  test('should display login page', async ({ page }) => {
    await page.goto('/login');

    await expect(page).toHaveTitle(/EduCRM/);
    await expect(page.getByRole('heading', { name: /kirish/i })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/parol/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /kirish/i })).toBeVisible();
  });

  test('should show validation errors for empty form', async ({ page }) => {
    await page.goto('/login');

    await page.getByRole('button', { name: /kirish/i }).click();

    // Should show validation errors
    await expect(page.getByText(/email/i)).toBeVisible();
  });

  test('should show error for invalid credentials', async ({ page }) => {
    await page.goto('/login');

    await page.getByLabel(/email/i).fill('invalid@example.com');
    await page.getByLabel(/parol/i).fill('wrongpassword');
    await page.getByRole('button', { name: /kirish/i }).click();

    // Should show error message
    await expect(page.getByText(/noto'g'ri/i)).toBeVisible({ timeout: 10000 });
  });

  test('should redirect to login when accessing protected route', async ({ page }) => {
    await page.goto('/dashboard');

    // Should be redirected to login
    await expect(page).toHaveURL(/login/);
  });
});

test.describe('Registration Flow', () => {
  test('should display register page', async ({ page }) => {
    await page.goto('/register');

    await expect(page.getByRole('heading', { name: /ro'yxatdan/i })).toBeVisible();
    await expect(page.getByLabel(/ism/i)).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/parol/i)).toBeVisible();
  });
});
