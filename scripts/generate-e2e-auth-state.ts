import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { loadEnvConfig } from "@next/env"

loadEnvConfig(process.cwd())

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/crmfy?schema=public"
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set("schema", "e2e")
  return resolved.toString()
}

const outputPath = process.env.E2E_AUTH_STATE_PATH?.trim() || "e2e/.auth/user.json"
const defaultAppUrl = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000"

process.env.DATABASE_URL =
  process.env.E2E_DATABASE_URL || buildE2EDatabaseUrl(process.env.DATABASE_URL)
process.env.DIRECT_URL =
  process.env.E2E_DIRECT_URL ||
  buildE2EDatabaseUrl(process.env.DIRECT_URL || process.env.E2E_DATABASE_URL || process.env.DATABASE_URL)

function shouldUseSecureE2ECookies(baseUrl: URL): boolean {
  if (baseUrl.protocol !== "https:") {
    return false
  }

  const host = baseUrl.hostname.toLowerCase()
  return host !== "127.0.0.1" && host !== "localhost"
}

interface PlaywrightStorageCookie {
  name: string
  value: string
  domain: string
  path: string
  expires: number
  httpOnly: boolean
  secure: boolean
  sameSite: "Strict" | "Lax" | "None"
}

interface PlaywrightStorageState {
  cookies: PlaywrightStorageCookie[]
  origins: Array<{
    origin: string
    localStorage: Array<{ name: string; value: string }>
  }>
}

async function main(): Promise<void> {
  const [
    { createSession },
    { CSRF_TOKEN_NAME, generateCsrfToken },
    { SESSION_COOKIE_NAME },
    { ensureAdminFixture },
    { prisma },
    { disconnectRedisClient },
  ] = await Promise.all([
    import("@/lib/server/auth"),
    import("@/lib/server/csrf"),
    import("@/lib/server/auth/cookies"),
    import("@/scripts/lib/create-admin-fixture"),
    import("@/lib/server/db"),
    import("@/lib/server/redis/client"),
  ])

  try {
    const fixture = await ensureAdminFixture()
    const sessionResult = await createSession(fixture.userId, fixture.workspaceId, undefined, {
      invalidateExisting: true,
    })
    const csrfToken = generateCsrfToken()

    const appUrl = new URL(defaultAppUrl)
    const secure = shouldUseSecureE2ECookies(appUrl)
    const cookieDomain = appUrl.hostname
    const cookiePath = "/"
    const cookieExpiresAt = Math.floor(sessionResult.session.expiresAt.getTime() / 1000)

    const storageState: PlaywrightStorageState = {
      cookies: [
        {
          name: SESSION_COOKIE_NAME,
          value: sessionResult.session.id,
          domain: cookieDomain,
          path: cookiePath,
          expires: cookieExpiresAt,
          httpOnly: true,
          secure,
          sameSite: "Strict",
        },
        {
          name: CSRF_TOKEN_NAME,
          value: csrfToken,
          domain: cookieDomain,
          path: cookiePath,
          expires: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
          httpOnly: true,
          secure,
          sameSite: "Strict",
        },
      ],
      origins: [],
    }

    const resolvedOutputPath = path.resolve(process.cwd(), outputPath)
    mkdirSync(path.dirname(resolvedOutputPath), { recursive: true })
    writeFileSync(resolvedOutputPath, JSON.stringify(storageState, null, 2), "utf8")
  } finally {
    await Promise.allSettled([prisma.$disconnect(), disconnectRedisClient()])
  }
}

void main()
