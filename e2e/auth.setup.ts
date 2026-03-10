import 'dotenv/config'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { expect, test as setup } from '@playwright/test'

import { ensureAdminFixture } from '@/scripts/lib/create-admin-fixture'

import { AUTH_STATE_PATH } from './auth-state'

const ADMIN_EMAIL = 'anonymed@duck.com'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Anonymed1@'

setup.setTimeout(90_000)

function ensureAuthDirectory() {
  mkdirSync(path.dirname(AUTH_STATE_PATH), { recursive: true })
}

setup('authenticate admin user', async ({ page }) => {
  ensureAuthDirectory()
  await ensureAdminFixture()

  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('CRMFY').first()).toBeVisible()
  const loginResult = await page.evaluate(
    async ({ email, password }) => {
      const csrfResponse = await fetch('/api/auth/csrf', {
        method: 'GET',
        credentials: 'include',
      })

      const csrfPayload = (await csrfResponse.json().catch(() => ({}))) as {
        csrfToken?: string
        error?: string
      }

      if (!csrfResponse.ok || !csrfPayload.csrfToken) {
        return {
          ok: false,
          status: csrfResponse.status,
          error: csrfPayload.error || 'csrf_failed',
        }
      }

      const loginResponse = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfPayload.csrfToken,
        },
        body: JSON.stringify({
          email,
          password,
        }),
      })

      const loginPayload = (await loginResponse.json().catch(() => ({}))) as {
        error?: string
      }

      return {
        ok: loginResponse.ok,
        status: loginResponse.status,
        error: loginPayload.error || null,
      }
    },
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  )

  expect(loginResult.ok, `Admin authentication failed: ${loginResult.status} ${loginResult.error ?? ''}`).toBe(true)

  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20_000 })

  await page.context().storageState({ path: AUTH_STATE_PATH })
})
