import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { loadEnvConfig } from "@next/env"
import { addMilliseconds } from "date-fns"

loadEnvConfig(process.cwd())

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/crmfy?schema=public"
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set("schema", "e2e")
  return resolved.toString()
}

const DEFAULT_OUTPUT_PATH = process.env.E2E_AUTH_STATE_PATH?.trim() || "e2e/.auth/user.json"
const DEFAULT_APP_URL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000"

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

export interface PlaywrightStorageState {
  cookies: PlaywrightStorageCookie[]
  origins: Array<{
    origin: string
    localStorage: Array<{ name: string; value: string }>
  }>
}

interface GenerateE2EAuthStateOptions {
  outputPath?: string
  appUrl?: string
}

export async function generateE2EAuthState(
  options: GenerateE2EAuthStateOptions = {}
): Promise<PlaywrightStorageState> {
  const [
    { CSRF_TOKEN_NAME, generateCsrfToken },
    { SESSION_COOKIE_NAME },
    { ensureAdminFixture },
    { prisma },
  ] = await Promise.all([
    import("@/lib/server/csrf"),
    import("@/lib/server/auth/cookies"),
    import("@/scripts/lib/create-admin-fixture"),
    import("@/lib/server/db"),
  ])

  const outputPath = options.outputPath?.trim() || DEFAULT_OUTPUT_PATH
  const defaultAppUrl = options.appUrl?.trim() || DEFAULT_APP_URL

  try {
    const fixture = await ensureAdminFixture()
    const expiresAt = addMilliseconds(new Date(), 24 * 60 * 60 * 1000)

    await prisma.session.deleteMany({
      where: {
        userId: fixture.userId,
        workspaceId: fixture.workspaceId,
      },
    })

    const sessionRecord = await prisma.session.create({
      data: {
        userId: fixture.userId,
        workspaceId: fixture.workspaceId,
        expiresAt,
        ipAddress: "unknown",
        userAgent: "unknown",
      },
    })
    const csrfToken = generateCsrfToken()

    const appUrl = new URL(defaultAppUrl)
    const secure = shouldUseSecureE2ECookies(appUrl)
    const cookieDomain = appUrl.hostname
    const cookiePath = "/"
    const cookieExpiresAt = Math.floor(sessionRecord.expiresAt.getTime() / 1000)

    const storageState: PlaywrightStorageState = {
      cookies: [
        {
          name: SESSION_COOKIE_NAME,
          value: sessionRecord.id,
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
    return storageState
  } finally {
    await prisma.$disconnect()
  }
}

async function main(): Promise<void> {
  await generateE2EAuthState()
}

if (import.meta.main) {
  await main()
}
