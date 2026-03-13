import { expect, test } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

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
    await expect(page.getByText('Kontaktlar').first()).toBeVisible()
    await expect(page.getByRole('button', { name: /kontakt qo'shish/i })).toBeVisible()
    await expect(page.getByPlaceholder(/kontaktlarni qidirish/i)).toBeVisible()
  })

  test('should open create contact modal', async ({ page }) => {
    await page.goto('/contacts')

    await page.getByRole('button', { name: /kontakt qo'shish/i }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Yangi kontakt')).toBeVisible()
    await expect(dialog.getByPlaceholder(/^John$/)).toBeVisible()
    await expect(dialog.getByPlaceholder(/^Doe$/)).toBeVisible()
    await expect(dialog.getByPlaceholder(/^\+1234567890$/)).toBeVisible()
  })

  test('should create a new contact', async ({ page }) => {
    await page.goto('/contacts')

    await page.getByRole('button', { name: /kontakt qo'shish/i }).click()

    const uniqueSuffix = Date.now().toString()
    const firstName = `Playwright${uniqueSuffix}`
    const lastName = 'Contact'
    const email = `playwright-${uniqueSuffix}@example.com`
    const dialog = page.getByRole('dialog')

    await dialog.getByPlaceholder(/^John$/).fill(firstName)
    await dialog.getByPlaceholder(/^Doe$/).fill(lastName)
    await dialog.getByPlaceholder(/^john@example\.com$/).fill(email)
    await dialog.getByPlaceholder(/^\+1234567890$/).fill('+998901234567')

    const createResponsePromise = page.waitForResponse((response) => {
      return response.url().includes('/api/contacts') && response.request().method() === 'POST'
    })
    await dialog.getByRole('button', { name: /^yaratish$/i }).click()
    const createResponse = await createResponsePromise
    expect(createResponse.ok()).toBeTruthy()

    await expect(dialog).not.toBeVisible({ timeout: 15_000 })
    await page.reload({ waitUntil: 'domcontentloaded' })
    const searchInput = page.getByPlaceholder(/kontaktlarni qidirish/i)
    await searchInput.fill(firstName)
    await expect(page.getByText(`${firstName} ${lastName}`)).toBeVisible({ timeout: 15_000 })
  })

  test('should search contacts', async ({ page }) => {
    await page.goto('/contacts')

    const searchInput = page.getByPlaceholder(/kontaktlarni qidirish/i)
    await searchInput.fill('playwright')

    await expect(searchInput).toHaveValue('playwright')
  })

  test('should open contact details from the list', async ({ page }) => {
    await page.goto('/contacts')

    await page.getByRole('button', { name: /kontakt qo'shish/i }).click()

    const uniqueSuffix = `${Date.now()}-detail`
    const firstName = `Detail${uniqueSuffix}`
    const lastName = 'Contact'
    const dialog = page.getByRole('dialog')

    await dialog.getByPlaceholder(/^John$/).fill(firstName)
    await dialog.getByPlaceholder(/^Doe$/).fill(lastName)
    const createResponsePromise = page.waitForResponse((response) => {
      return response.url().includes('/api/contacts') && response.request().method() === 'POST'
    })
    await dialog.getByRole('button', { name: /^yaratish$/i }).click()
    const createResponse = await createResponsePromise
    expect(createResponse.ok()).toBeTruthy()

    await page.reload({ waitUntil: 'domcontentloaded' })
    const searchInput = page.getByPlaceholder(/kontaktlarni qidirish/i)
    await searchInput.fill(firstName)
    await expect(page.getByText(`${firstName} ${lastName}`)).toBeVisible({ timeout: 15_000 })
    await page.getByText(`${firstName} ${lastName}`).click()

    const detailDialog = page.getByRole('dialog', { name: new RegExp(`${firstName} ${lastName}`) })
    await expect(detailDialog).toBeVisible()
    await expect(detailDialog.getByText('Kontakt ma\'lumotlari')).toBeVisible()
  })
})
