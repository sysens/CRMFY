import { mkdirSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'

import { loadEnvConfig } from '@next/env'
import { expect, test as setup } from '@playwright/test'

import { SESSION_COOKIE_NAME } from '@/lib/server/auth/cookies'
import { CSRF_TOKEN_NAME } from '@/lib/server/csrf'
import { AUTH_STATE_PATH } from './auth-state'

loadEnvConfig(process.cwd())

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = 'postgresql://postgres:postgres@127.0.0.1:5432/crmfy?schema=public'
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set('schema', 'e2e')
  return resolved.toString()
}

const DEFAULT_E2E_DATABASE_URL = buildE2EDatabaseUrl(process.env.E2E_DATABASE_URL || process.env.DATABASE_URL)
const DEFAULT_APP_URL = 'http://127.0.0.1:3000'

setup.setTimeout(90_000)

process.env.DATABASE_URL =
  process.env.E2E_DATABASE_URL || buildE2EDatabaseUrl(process.env.DATABASE_URL || DEFAULT_E2E_DATABASE_URL)
process.env.DIRECT_URL =
  process.env.E2E_DIRECT_URL ||
  buildE2EDatabaseUrl(
    process.env.DIRECT_URL ||
      process.env.E2E_DATABASE_URL ||
      process.env.DATABASE_URL ||
      DEFAULT_E2E_DATABASE_URL,
  )

function ensureAuthDirectory() {
  mkdirSync(path.dirname(AUTH_STATE_PATH), { recursive: true })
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

async function generateAuthState(): Promise<PlaywrightStorageState> {
  await new Promise<void>((resolve, reject) => {
    const child =
      process.platform === 'win32'
        ? spawn(process.env.ComSpec || 'cmd.exe', ['/c', 'bun', 'run', 'scripts/generate-e2e-auth-state.ts'], {
            cwd: process.cwd(),
            env: {
              ...process.env,
              E2E_AUTH_STATE_PATH: AUTH_STATE_PATH,
              PLAYWRIGHT_BASE_URL: process.env.PLAYWRIGHT_BASE_URL || DEFAULT_APP_URL,
            },
            stdio: 'inherit',
          })
        : spawn('bun', ['run', 'scripts/generate-e2e-auth-state.ts'], {
            cwd: process.cwd(),
            env: {
              ...process.env,
              E2E_AUTH_STATE_PATH: AUTH_STATE_PATH,
              PLAYWRIGHT_BASE_URL: process.env.PLAYWRIGHT_BASE_URL || DEFAULT_APP_URL,
            },
            stdio: 'inherit',
          })

    child.once('error', reject)
    child.once('exit', (code) => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`generate-e2e-auth-state failed with exit code ${code ?? 1}`))
    })
  })

  const rawState = readFileSync(AUTH_STATE_PATH, 'utf8')
  return JSON.parse(rawState) as PlaywrightStorageState
}

setup('authenticate admin user', async ({ request }) => {
  ensureAuthDirectory()
  const storageState = await generateAuthState()
  const sessionCookie = storageState.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)
  const csrfCookie = storageState.cookies.find((cookie) => cookie.name === CSRF_TOKEN_NAME)

  expect(sessionCookie?.value, 'Session cookie missing from generated auth state').toBeTruthy()
  expect(csrfCookie?.value, 'CSRF cookie missing from generated auth state').toBeTruthy()

  const cookieHeader = [
    `${SESSION_COOKIE_NAME}=${sessionCookie?.value}`,
    `${CSRF_TOKEN_NAME}=${csrfCookie?.value}`,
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
