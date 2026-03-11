import { execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

import { loadEnvConfig } from '@next/env'
import { expect, test as setup } from '@playwright/test'

import { AUTH_STATE_PATH } from './auth-state'

loadEnvConfig(process.cwd())

const execFileAsync = promisify(execFile)

const ADMIN_EMAIL = 'anonymed@duck.com'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Anonymed1@'
const DEFAULT_E2E_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/crmfy?schema=public'

setup.setTimeout(90_000)

process.env.DATABASE_URL =
  process.env.E2E_DATABASE_URL || process.env.DATABASE_URL || DEFAULT_E2E_DATABASE_URL
process.env.DIRECT_URL =
  process.env.E2E_DIRECT_URL ||
  process.env.DIRECT_URL ||
  process.env.E2E_DATABASE_URL ||
  process.env.DATABASE_URL ||
  DEFAULT_E2E_DATABASE_URL

function ensureAuthDirectory() {
  mkdirSync(path.dirname(AUTH_STATE_PATH), { recursive: true })
}

async function ensureAdminFixtureForE2E(): Promise<void> {
  await execFileAsync(
    process.execPath,
    ['--import', 'tsx', path.join(process.cwd(), 'scripts/create-admin.ts')],
    {
      cwd: process.cwd(),
      env: process.env,
      windowsHide: true,
    },
  )
}

setup('authenticate admin user', async ({ request }) => {
  ensureAuthDirectory()
  await ensureAdminFixtureForE2E()

  const csrfResponse = await request.get('/api/auth/csrf')
  const csrfPayload = (await csrfResponse.json().catch(() => ({}))) as {
    csrfToken?: string
    error?: string
  }

  expect(
    csrfResponse.ok() && typeof csrfPayload.csrfToken === 'string' && csrfPayload.csrfToken.length > 0,
    `CSRF bootstrap failed: ${csrfResponse.status()} ${csrfPayload.error ?? ''}`,
  ).toBe(true)

  const csrfToken = csrfPayload.csrfToken as string

  const loginResponse = await request.post('/api/auth/login', {
    headers: {
      'Content-Type': 'application/json',
      'x-csrf-token': csrfToken,
    },
    data: {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    },
  })

  const loginPayload = (await loginResponse.json().catch(() => ({}))) as {
    error?: string
  }

  expect(
    loginResponse.ok(),
    `Admin authentication failed: ${loginResponse.status()} ${loginPayload.error ?? ''}`,
  ).toBe(true)

  const sessionResponse = await request.get('/api/auth/session')
  expect(sessionResponse.ok(), `Session check failed: ${sessionResponse.status()}`).toBe(true)

  await request.storageState({ path: AUTH_STATE_PATH })
})
