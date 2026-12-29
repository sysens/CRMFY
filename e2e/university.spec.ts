import { expect, test } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

test.describe('University Page', () => {
  test.use({ storageState: AUTH_STATE_PATH })

  test('should display universities page for authenticated users', async ({ page }) => {
    await page.goto('/university', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL(/\/university(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByRole('heading', { name: 'Universitetlar', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /universitet qo'shish/i })).toBeVisible({ timeout: 15_000 })
  })
})
