import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { loadEnvConfig } from "@next/env"
import { PrismaClient } from "@prisma/client"

import { createPgAdapter } from "../lib/server/db/adapter"
import { buildE2EDatabaseUrl } from "./lib/e2e-database-url.mjs"

loadEnvConfig(process.cwd())

const DEFAULT_OUTPUT_PATH = process.env.E2E_AUTH_STATE_PATH?.trim() || "e2e/.auth/user.json"
const DEFAULT_APP_URL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000"
const E2E_SESSION_IP_ADDRESS = "127.0.0.1"
const E2E_SESSION_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36"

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
    { createRedisSession, deleteAllUserSessions, deleteAllUserRefreshTokens },
    { disconnectRedisClient },
  ] = await Promise.all([
    import("@/lib/server/csrf"),
    import("@/lib/server/auth/cookies"),
    import("@/scripts/lib/create-admin-fixture"),
    import("@/lib/server/auth/redis-session"),
    import("@/lib/server/redis/client"),
  ])

  const prisma = new PrismaClient({
    adapter: createPgAdapter(process.env.DIRECT_URL || process.env.DATABASE_URL),
  })

  const outputPath = options.outputPath?.trim() || DEFAULT_OUTPUT_PATH
  const defaultAppUrl = options.appUrl?.trim() || DEFAULT_APP_URL

  try {
    // E2E schema vaqtinchalik: credential env bo'lmasa test-only email + random parol.
    const fixture = await ensureAdminFixture({ allowEphemeralDefaults: true })
    // /university sahifasi ta'lim moduliga tegishli, yangi workspace'da u sukut bo'yicha o'chiq.
    await prisma.workspace.update({
      where: { id: fixture.workspaceId },
      data: { industry: "education_consulting", enabledModules: ["education"] },
    })

    const user = await prisma.user.findUnique({
      where: { id: fixture.userId },
      include: {
        memberships: {
          where: { workspaceId: fixture.workspaceId },
          include: {
            workspace: true,
            customRole: {
              select: { id: true, name: true },
            },
          },
          take: 1,
        },
      },
    })

    if (!user) {
      throw new Error(`E2E auth bootstrap user not found: ${fixture.userId}`)
    }

    const membership = user.memberships[0] ?? null
    if (!membership) {
      throw new Error(`E2E auth bootstrap membership not found: ${fixture.workspaceId}`)
    }

    const workspace = membership.workspace

    await prisma.session.deleteMany({
      where: {
        userId: fixture.userId,
        workspaceId: fixture.workspaceId,
      },
    })

    await deleteAllUserSessions(fixture.userId)
    await deleteAllUserRefreshTokens(fixture.userId)

    const sessionRecord = await createRedisSession(
      fixture.userId,
      fixture.workspaceId,
      {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        isAdmin: user.isAdmin,
        createdAt: user.createdAt.toISOString(),
      },
      {
        id: workspace.id,
        name: workspace.name,
        hasBranches: workspace.hasBranches,
        structureMode: workspace.structureMode,
        autoAssignLeads: workspace.autoAssignLeads,
        createdAt: workspace.createdAt.toISOString(),
      },
      {
        workspaceId: membership.workspaceId,
        userId: membership.userId,
        role: membership.role,
        branchId: membership.branchId,
        departmentId: membership.departmentId,
        orgUnitId: membership.orgUnitId,
        customRoleId: membership.customRoleId,
        customRoleName: membership.customRole?.name ?? null,
      },
      E2E_SESSION_IP_ADDRESS,
      E2E_SESSION_USER_AGENT
    )
    // Ilova bazada qatori yo'q sessiyani bekor qilingan deb hisoblaydi.
    await prisma.session.create({
      data: {
        id: sessionRecord.id,
        userId: fixture.userId,
        workspaceId: fixture.workspaceId,
        expiresAt: new Date(sessionRecord.expiresAt),
        ipAddress: E2E_SESSION_IP_ADDRESS,
        userAgent: E2E_SESSION_USER_AGENT,
      },
    })
    const csrfToken = generateCsrfToken()

    const appUrl = new URL(defaultAppUrl)
    const secure = shouldUseSecureE2ECookies(appUrl)
    const cookieDomain = appUrl.hostname
    const cookiePath = "/"
    const cookieExpiresAt = Math.floor(new Date(sessionRecord.expiresAt).getTime() / 1000)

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
          sameSite: "Lax",
        },
        {
          name: CSRF_TOKEN_NAME,
          value: csrfToken,
          domain: cookieDomain,
          path: cookiePath,
          expires: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
          httpOnly: true,
          secure,
          sameSite: "Lax",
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
    await disconnectRedisClient()
  }
}

async function main(): Promise<void> {
  await generateE2EAuthState()
}

function isExecutedDirectly(): boolean {
  const entryPath = process.argv[1]
  if (!entryPath) {
    return false
  }

  return pathToFileURL(path.resolve(entryPath)).href === import.meta.url
}

if (isExecutedDirectly()) {
  // lib/server/db ulanishi va taymeri jarayonni ochiq ushlab turadi, shuning uchun aniq chiqiladi.
  void main().then(() => process.exit(0)).catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
}
