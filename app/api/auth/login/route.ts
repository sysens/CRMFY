import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import {
  createSession,
  setSessionCookie,
  verifyPassword,
  createRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
} from "@/lib/server/auth"
import { authMembershipSelect } from "@/lib/server/auth/workspace-membership-select"
import { rateLimit, getIP, resolveRateLimitOnError } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import { notifyAuthActivity } from "@/lib/server/monitoring/activity-alerts"
import { generateCsrfToken, setCsrfCookieOnResponse, validateCsrfToken } from "@/lib/server/csrf"
import type { WorkspaceRole } from "@/lib/shared/workspace-role"

// Route segment config for Next.js
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const schema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  workspaceId: z.string().optional(),
  rememberMe: z.boolean().optional(),
})

const LEGACY_RESERVED_ROLE_NAMES = new Set(["agent", "manager", "member", "custom"])

type LoginMembership = {
  workspaceId: string
  role: WorkspaceRole
  workspace: {
    id: string
    name: string
  }
  customRole: {
    name: string | null
  } | null
}

function sanitizeCustomRoleName(name?: string | null): string | null {
  const normalized = (name ?? "").trim()
  if (!normalized) return null
  if (LEGACY_RESERVED_ROLE_NAMES.has(normalized.toLowerCase())) return null
  return normalized
}

export async function POST(req: NextRequest) {
  // ✅ Validate CSRF token first
  const csrfValidation = await validateCsrfToken(req)
  if (!csrfValidation.valid) {
    logger.warn({ reason: csrfValidation.reason }, "CSRF validation failed on login")
    return NextResponse.json(
      { error: "Security validation failed. Please refresh the page and try again." },
      { status: 403 }
    )
  }

  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `login:${ip}`,
    limit: 5,
    windowSeconds: 900,
    onError: resolveRateLimitOnError("memory-fallback"),
  })

  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: `Too many login attempts. Please try again in ${limiter.reset} seconds.` },
      { status: 429 }
    )
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { email, password, workspaceId, rememberMe } = parsed.data
  const normalizedEmail = email.toLowerCase()
  const existingRefreshToken = req.cookies.get("rid")?.value

  try {
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } })
    
    const dummyHash = "$2a$10$dummyhashtopreventtimingattacksdummyhash"
    const passwordToVerify = user?.passwordHash ?? dummyHash
    const ok = await verifyPassword(password, passwordToVerify)
    
    if (!user || !ok) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 })
    }

    const memberships = (await prisma.workspaceMember.findMany({
      where: { userId: user.id },
      select: authMembershipSelect,
    })) as LoginMembership[]

    if (memberships.length === 0) {
      return NextResponse.json({ error: "User has no workspaces" }, { status: 400 })
    }

    const chosen = workspaceId
      ? memberships.find((m) => m.workspaceId === workspaceId)
      : memberships[0]

    if (!chosen) {
      return NextResponse.json({ error: "Workspace not found for user" }, { status: 403 })
    }

    const sessionResult = await createSession(user.id, chosen.workspaceId, req, {
      invalidateExisting: true,
    })

    await revokeRefreshTokenValue(existingRefreshToken)

    const cleanedCustomRoleName = sanitizeCustomRoleName(chosen.customRole?.name ?? null)

    const res = NextResponse.json({
      user: { id: user.id, email: user.email, name: user.name, isAdmin: user.isAdmin },
      workspace: { id: chosen.workspace.id, name: chosen.workspace.name },
      membership: {
        role: chosen.role,
        customRoleName: cleanedCustomRoleName,
        displayRole: chosen.role === "admin" ? "admin" : (cleanedCustomRoleName ?? undefined),
      },
    })

    setSessionCookie(res, sessionResult.session.id, sessionResult.session.expiresAt, req)
    clearRefreshCookie(res, req)

    const csrfToken = generateCsrfToken()
    setCsrfCookieOnResponse(res, csrfToken, req)

    if (rememberMe) {
      try {
        const { token, expiresAt } = await createRefreshToken(user.id, req)
        setRefreshCookie(res, token, expiresAt, req)
      } catch (refreshError) {
        logger.warn({ err: refreshError, userId: user.id }, "Refresh token creation failed, continuing without remember-me")
      }
    }

    logger.info({ userId: user.id, ip: sessionResult.ipAddress }, "User logged in")
    void notifyAuthActivity({
      event: "login",
      userId: user.id,
      workspaceId: chosen.workspaceId,
      sessionId: sessionResult.session.id,
      ipAddress: sessionResult.ipAddress,
    }).catch((error: unknown) => {
      logger.warn({ err: error, userId: user.id }, "[monitoring-bot] failed to report login activity")
    })
    return res
  } catch (error) {
    const dbError = error as { code?: string; message?: string }
    if (dbError.code === 'P1001' || dbError.message?.includes("Can't reach database")) {
      return NextResponse.json({ error: "Database connection failed. Please try again later." }, { status: 503 })
    }
    logger.error({ err: error }, "Login error")
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
