import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { expect, test as setup } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

const ADMIN_EMAIL = 'anonymed@duck.com'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Anonymed1@'

setup.setTimeout(90_000)

function ensureAuthDirectory() {
  mkdirSync(path.dirname(AUTH_STATE_PATH), { recursive: true })
}

async function runCreateAdmin(): Promise<string> {
  const { ensureAdminFixture } = await import('../scripts/lib/create-admin-fixture')
  const result = await ensureAdminFixture()
  process.stdout.write(`Creating/Updating admin user...\n`)
  process.stdout.write(`Admin user created/updated successfully!\n`)
  process.stdout.write(`================================\n`)
  process.stdout.write(`Email: ${result.email}\n`)
  process.stdout.write(`Workspace: ${result.workspaceName}\n`)
  process.stdout.write(`Workspace ID: ${result.workspaceId}\n`)
  process.stdout.write(`================================\n`)
  return result.workspaceId
}
setup('authenticate admin user', async ({ page }) => {
  ensureAuthDirectory()
  await runCreateAdmin()

  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('CRMFY').first()).toBeVisible()

  const emailInput = page.getByLabel(/email/i)
  const passwordInput = page.locator('#password')
  const submitButton = page.getByRole('button', { name: /kirish/i })

  await emailInput.fill(ADMIN_EMAIL)
  await passwordInput.fill(ADMIN_PASSWORD)
  await expect(submitButton).toBeEnabled({ timeout: 15_000 })
  await submitButton.click()

  await page.waitForURL(/\/dashboard(?:\?|$)/, { timeout: 20_000 })
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 })

  await page.context().storageState({ path: AUTH_STATE_PATH })
})
