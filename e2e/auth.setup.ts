import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { loadEnvConfig } from '@next/env'
import { expect, test as setup } from '@playwright/test'

import { createSession } from '@/lib/server/auth'
import { CSRF_TOKEN_NAME, generateCsrfToken } from '@/lib/server/csrf'
import { SESSION_COOKIE_NAME } from '@/lib/server/auth/cookies'
import { ensureAdminFixture } from '@/scripts/lib/create-admin-fixture'
import { AUTH_STATE_PATH } from './auth-state'

loadEnvConfig(process.cwd())

const DEFAULT_E2E_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/crmfy?schema=public'
const DEFAULT_APP_URL = 'http://127.0.0.1:3000'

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

interface AdminFixtureResult {
  userId: string
  workspaceId: string
}

interface PlaywrightStorageCookie {
  name: string
  value: string
  domain: string
  path: string
  expires: number
  httpOnly: boolean
  secure: boolean
  sameSite: 'Strict' | 'Lax' | 'None'
}

interface PlaywrightStorageState {
  cookies: PlaywrightStorageCookie[]
  origins: Array<{
    origin: string
    localStorage: Array<{ name: string; value: string }>
  }>
}

async function ensureAdminFixtureForE2E(): Promise<AdminFixtureResult> {
  const fixture = await ensureAdminFixture()

  return {
    userId: fixture.userId,
    workspaceId: fixture.workspaceId,
  }
}

function shouldUseSecureE2ECookies(baseUrl: URL): boolean {
  if (baseUrl.protocol !== 'https:') {
    return false
  }

  const host = baseUrl.hostname.toLowerCase()
  return host !== '127.0.0.1' && host !== 'localhost'
}

function buildAuthStorageState(
  sessionId: string,
  csrfToken: string,
  expiresAt: Date
): PlaywrightStorageState {
  const appUrl = new URL(process.env.PLAYWRIGHT_BASE_URL || DEFAULT_APP_URL)
  const secure = shouldUseSecureE2ECookies(appUrl)
  const cookieDomain = appUrl.hostname
  const cookiePath = '/'
  const cookieExpiresAt = Math.floor(expiresAt.getTime() / 1000)

  return {
    cookies: [
      {
        name: SESSION_COOKIE_NAME,
        value: sessionId,
        domain: cookieDomain,
        path: cookiePath,
        expires: cookieExpiresAt,
        httpOnly: true,
        secure,
        sameSite: 'Strict',
      },
      {
        name: CSRF_TOKEN_NAME,
        value: csrfToken,
        domain: cookieDomain,
        path: cookiePath,
        expires: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
        httpOnly: true,
        secure,
        sameSite: 'Strict',
      },
    ],
    origins: [],
  }
}

setup('authenticate admin user', async ({ request }) => {
  ensureAuthDirectory()
  const fixture = await ensureAdminFixtureForE2E()
  const sessionResult = await createSession(fixture.userId, fixture.workspaceId, undefined, {
    invalidateExisting: true,
  })
  const csrfToken = generateCsrfToken()
  const storageState = buildAuthStorageState(
    sessionResult.session.id,
    csrfToken,
    sessionResult.session.expiresAt,
  )

  writeFileSync(AUTH_STATE_PATH, JSON.stringify(storageState, null, 2), 'utf8')

  const cookieHeader = [
    `${SESSION_COOKIE_NAME}=${sessionResult.session.id}`,
    `${CSRF_TOKEN_NAME}=${csrfToken}`,
  ].join('; ')

  const sessionResponse = await request.get('/api/auth/session', {
    headers: {
      Cookie: cookieHeader,
    },
  })

  expect(sessionResponse.ok(), `Session check failed: ${sessionResponse.status()}`).toBe(true)
  const sessionPayload = (await sessionResponse.json()) as {
    authenticated?: boolean
  }
  expect(sessionPayload.authenticated).toBe(true)
})
