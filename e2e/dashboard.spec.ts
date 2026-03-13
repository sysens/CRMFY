import { expect, test } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

test.describe('Dashboard Access Control', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('should redirect to login when not authenticated', async ({ page }) => {
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/login/, { timeout: 15_000 })
  })

  test('should redirect to login when analytics is opened without authentication', async ({ page }) => {
    await page.goto('/analytics', { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/login/, { timeout: 15_000 })
  })

  test('should redirect to login when tasks is opened without authentication', async ({ page }) => {
    await page.goto('/tasks', { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/login/, { timeout: 15_000 })
  })
})

test.describe('Dashboard Authenticated Flow', () => {
  test.use({ storageState: AUTH_STATE_PATH })

  test('should display dashboard components when authenticated', async ({ page }) => {
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL(/\/dashboard(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Yangilash', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Moslashtirish', exact: true })).toBeVisible({ timeout: 15_000 })
  })

  test('should open contacts page when authenticated', async ({ page }) => {
    await page.goto('/contacts', { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/\/contacts(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByText('Kontaktlar').first()).toBeVisible({ timeout: 15_000 })
  })

  test('should open deals page when authenticated', async ({ page }) => {
    await page.goto('/deals', { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/\/deals(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByRole('heading', { name: 'Deals' })).toBeVisible({ timeout: 15_000 })
  })

  test('should open analytics page when authenticated', async ({ page }) => {
    await page.goto('/analytics', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL(/\/analytics(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Analitika va Hisobotlar')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /eksport/i })).toBeVisible({ timeout: 15_000 })
  })

  test('should open tasks page when authenticated', async ({ page }) => {
    await page.goto('/tasks', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL(/\/tasks(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByRole('heading', { name: 'Vazifalar' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /^Vazifa qo'shish$/i })).toBeVisible({ timeout: 15_000 })
  })
})
