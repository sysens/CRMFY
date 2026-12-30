import { expect, test, type Locator, type Page } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

/** Ro'yxatdan mijozni qidiradi. Sahifa hali hydrate bo'lmagan bo'lsa, qidiruvni qaytaradi. */
async function findContactRow(page: Page, fullName: string): Promise<Locator> {
  const searchInput = page.getByPlaceholder(/mijozlarni qidirish/i)
  const row = page.getByRole('row').filter({ hasText: fullName })

  await expect(async () => {
    await searchInput.fill('')
    await searchInput.fill(fullName)
    await expect(row).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 30_000 })

  return row
}

test.describe('Contacts Page', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('should redirect to login when not authenticated', async ({ page }) => {
    await page.goto('/contacts')
    await expect(page).toHaveURL(/login/)
  })
})

test.describe('Contacts Authenticated Flow', () => {
  test.use({ storageState: AUTH_STATE_PATH })

  test('should display contacts page for authenticated users', async ({ page }) => {
    await page.goto('/contacts')

    await expect(page).toHaveURL(/\/contacts(?:\?|$)/)
    await expect(page.getByText('Mijozlar', { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /mijoz qo'shish/i })).toBeVisible()
    await expect(page.getByPlaceholder(/mijozlarni qidirish/i)).toBeVisible()
  })

  test('should open create contact modal', async ({ page }) => {
    await page.goto('/contacts')

    await page.getByRole('button', { name: /mijoz qo'shish/i }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Yangi kontakt')).toBeVisible()
    await expect(dialog.getByLabel('Ism', { exact: true })).toBeVisible()
    await expect(dialog.getByLabel('Familya', { exact: true })).toBeVisible()
    await expect(dialog.getByLabel('Telefon', { exact: true })).toBeVisible()
  })

  test('should create a new contact', async ({ page }) => {
    await page.goto('/contacts')

    await page.getByRole('button', { name: /mijoz qo'shish/i }).click()

    const uniqueSuffix = Date.now().toString()
    const firstName = `Playwright${uniqueSuffix}`
    const lastName = 'Contact'
    const email = `playwright-${uniqueSuffix}@example.com`
    const dialog = page.getByRole('dialog')

    await dialog.getByLabel('Ism', { exact: true }).fill(firstName)
    await dialog.getByLabel('Familya', { exact: true }).fill(lastName)
    await dialog.getByLabel('Elektron pochta', { exact: true }).fill(email)
    await dialog.getByLabel('Telefon', { exact: true }).fill(`+99890${uniqueSuffix.slice(-7)}`)

    const createResponsePromise = page.waitForResponse((response) => {
      return response.url().includes('/api/contacts') && response.request().method() === 'POST'
    })
    await dialog.getByRole('button', { name: /^yaratish$/i }).click()
    const createResponse = await createResponsePromise
    expect(createResponse.ok()).toBeTruthy()

    await expect(dialog).not.toBeVisible({ timeout: 15_000 })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await findContactRow(page, `${firstName} ${lastName}`)
  })

  test('should search contacts', async ({ page }) => {
    await page.goto('/contacts')

    const searchInput = page.getByPlaceholder(/mijozlarni qidirish/i)
    await searchInput.fill('playwright')

    await expect(searchInput).toHaveValue('playwright')
  })

  test('should open contact details from the list', async ({ page }) => {
    await page.goto('/contacts')

    await page.getByRole('button', { name: /mijoz qo'shish/i }).click()

    const uniqueSuffix = `${Date.now()}-detail`
    const firstName = `Detail${uniqueSuffix}`
    const lastName = 'Contact'
    const dialog = page.getByRole('dialog')

    await dialog.getByLabel('Ism', { exact: true }).fill(firstName)
    await dialog.getByLabel('Familya', { exact: true }).fill(lastName)
    const createResponsePromise = page.waitForResponse((response) => {
      return response.url().includes('/api/contacts') && response.request().method() === 'POST'
    })
    await dialog.getByRole('button', { name: /^yaratish$/i }).click()
    const createResponse = await createResponsePromise
    expect(createResponse.ok()).toBeTruthy()

    await page.reload({ waitUntil: 'domcontentloaded' })
    const fullName = `${firstName} ${lastName}`
    const row = await findContactRow(page, fullName)

    // Qatorni bosish tezkor ko'rish oynasini ochadi
    await row.getByText('Faol', { exact: true }).click()
    const detailDialog = page.getByRole('dialog', { name: fullName })
    await expect(detailDialog).toBeVisible()
    await expect(detailDialog.getByText('Kontakt ma\'lumotlari')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(detailDialog).not.toBeVisible()

    // Ismni bosish mijozning to'liq sahifasini ochadi
    await row.getByRole('link', { name: fullName }).click()
    await expect(page).toHaveURL(/\/contacts\/[^/?]+/, { timeout: 15_000 })
    await expect(page.getByRole('heading', { name: fullName })).toBeVisible({ timeout: 15_000 })
  })
})
