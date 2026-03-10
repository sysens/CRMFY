import { expect, test } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

test.describe('Inbox Page', () => {
  test.use({ storageState: AUTH_STATE_PATH })

  test('should display inbox page and filters for authenticated users', async ({ page }) => {
    await page.goto('/inbox', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL(/\/inbox(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByPlaceholder(/chatlarni qidirish/i)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /barchasi/i }).first()).toBeVisible({ timeout: 15_000 })
  })
})
