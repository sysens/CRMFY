import { expect, test } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

test.describe('Leads Page', () => {
  test.use({ storageState: AUTH_STATE_PATH })

  test('should display leads page for authenticated users', async ({ page }) => {
    await page.goto('/leads', { waitUntil: 'domcontentloaded' })

    await expect(page).toHaveURL(/\/leads(?:\?|$)/, { timeout: 15_000 })
    await expect(page.getByText('Lidlar').first()).toBeVisible({ timeout: 15_000 })
    // `disabled: false` — kanban'dagi "Yangi lid" nomli bosqich sarlavhasi (disabled) hisobga olinmaydi
    await expect(
      page.getByRole('button', { name: 'Yangi lid', exact: true, disabled: false })
    ).toBeVisible({ timeout: 15_000 })
  })
})
