import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { isDatabaseConnectionFailure } from "@/lib/server/db/connection-errors"
import {
  createSession,
  setSessionCookie,
  verifyPassword,
  getDummyPasswordHash,
  createRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
  deleteSession,
  getSessionId,
} from "@/lib/server/auth"
import {
  getLoginAccountLimiterConfig,
  getLoginAccountRateLimitId,
  getLoginIpLimiterConfig,
  resetLoginAccountLimit,
} from "@/lib/server/auth/login-rate-limit"
import { authMembershipSelect } from "@/lib/server/auth/workspace-membership-select"
import { getIP, checkRateLimit, peekRateLimit } from "@/lib/server/rate-limit"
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

/** Muvaffaqiyatsiz urinishni sanaydi; limit shu urinishda tugagan bo'lsa, to'suvchi natijani qaytaradi. */
async function recordFailedLoginAttempt(ip: string, accountRateLimitId: string) {
  try {
    const results = await Promise.all([
      checkRateLimit(ip, getLoginIpLimiterConfig()),
      checkRateLimit(accountRateLimitId, getLoginAccountLimiterConfig()),
    ])
    return results.find((result) => !result.allowed)
  } catch (error) {
    logger.warn({ err: error }, "Failed to record failed login attempt")
  }
}

function tooManyLoginAttempts(retryAfter = 60): NextResponse {
  return NextResponse.json(
    { error: `Juda ko'p urinish. ${retryAfter} soniyadan keyin qayta urinib ko'ring.`, retryAfter },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  )
}

// Dummy hash'ni oldindan hisoblab qo'yamiz, birinchi so'rov sekinroq bo'lib qolmasin.
void Promise.resolve()
  .then(() => getDummyPasswordHash())
  .catch(() => undefined)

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
      // "CSRF" so'zi matnda qolishi shart: fetchWithCsrf shu so'z bo'yicha tokenni yangilab qayta yuboradi
      { error: "CSRF token noto'g'ri. Sahifani yangilab, qayta urinib ko'ring." },
      { status: 403 }
    )
  }

  const ip = getIP(req)
  const ipLimiter = await peekRateLimit(ip, getLoginIpLimiterConfig())
  if (!ipLimiter.allowed) {
    return tooManyLoginAttempts(ipLimiter.retryAfter)
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Kiritilgan ma'lumotlar noto'g'ri", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { email, password, workspaceId, rememberMe } = parsed.data
  const normalizedEmail = email.toLowerCase()
  const existingRefreshToken = req.cookies.get("rid")?.value
  const accountRateLimitId = getLoginAccountRateLimitId(normalizedEmail)

  const accountLimiter = await peekRateLimit(accountRateLimitId, getLoginAccountLimiterConfig())
  if (!accountLimiter.allowed) {
    return tooManyLoginAttempts(accountLimiter.retryAfter)
  }

  try {
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } })

    // Foydalanuvchi bo'lmasa ham haqiqiy bcrypt hash bilan solishtiramiz (timing bir xil).
    const passwordToVerify = user?.passwordHash || (await getDummyPasswordHash())
    const ok = await verifyPassword(password, passwordToVerify)

    if (!user || !ok) {
      const blocked = await recordFailedLoginAttempt(ip, accountRateLimitId)
      return blocked
        ? tooManyLoginAttempts(blocked.retryAfter)
        : NextResponse.json({ error: "Email yoki parol noto'g'ri" }, { status: 401 })
    }

    // Bir vaqtda yuborilgan urinishlar boshlang'ich tekshiruvdan birga o'tadi. Limit shu orada tugagan
    // bo'lsa, to'g'ri parol ham xuddi xatosidek 429 oladi — aks holda javobdan parolni topib olish mumkin.
    const [ipRecheck, accountRecheck] = await Promise.all([
      peekRateLimit(ip, getLoginIpLimiterConfig()),
      peekRateLimit(accountRateLimitId, getLoginAccountLimiterConfig()),
    ])
    if (!ipRecheck.allowed || !accountRecheck.allowed) {
      return tooManyLoginAttempts((accountRecheck.allowed ? ipRecheck : accountRecheck).retryAfter)
    }

    // IP hisoblagichi tozalanmaydi: aks holda bitta to'g'ri akkaunt hujumchiga limitni nolga tushirib beradi.
    await resetLoginAccountLimit(normalizedEmail)

    const memberships = (await prisma.workspaceMember.findMany({
      where: { userId: user.id },
      select: authMembershipSelect,
      orderBy: { createdAt: "asc" },
    })) as LoginMembership[]

    // A'zoligi qolmagan foydalanuvchi ham kiradi: dashboard layout uni /onboarding/workspace ga yo'naltiradi
    const chosen: LoginMembership | undefined = workspaceId
      ? memberships.find((m) => m.workspaceId === workspaceId)
      : memberships[0]

    if (workspaceId && !chosen) {
      return NextResponse.json({ error: "Siz bu ish maydoniga a'zo emassiz" }, { status: 403 })
    }

    // Boshqa qurilmalar tizimda qoladi; faqat shu brauzerning avvalgi sessiyasi almashtiriladi
    const sessionResult = await createSession(user.id, chosen?.workspaceId ?? null, req, {
      invalidateExisting: false,
      browserSession: !rememberMe,
    })

    const previousSessionId = getSessionId(req)
    if (previousSessionId) await deleteSession(previousSessionId)
    await revokeRefreshTokenValue(existingRefreshToken)

    const cleanedCustomRoleName = sanitizeCustomRoleName(chosen?.customRole?.name ?? null)

    const res = NextResponse.json({
      user: { id: user.id, email: user.email, name: user.name, isAdmin: user.isAdmin },
      workspace: chosen ? { id: chosen.workspace.id, name: chosen.workspace.name } : null,
      membership: chosen
        ? {
            role: chosen.role,
            customRoleName: cleanedCustomRoleName,
            displayRole: chosen.role === "admin" ? "admin" : (cleanedCustomRoleName ?? undefined),
          }
        : null,
    })

    setSessionCookie(res, sessionResult.session.id, rememberMe ? sessionResult.session.expiresAt : null, req)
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
      workspaceId: chosen?.workspaceId ?? null,
      sessionId: sessionResult.session.id,
      ipAddress: sessionResult.ipAddress,
    }).catch((error: unknown) => {
      logger.warn({ err: error, userId: user.id }, "[monitoring-bot] failed to report login activity")
    })
    return res
  } catch (error) {
    const dbError = error as { code?: string; message?: string }
    if (dbError.code === 'P1001' || dbError.message?.includes("Can't reach database") || isDatabaseConnectionFailure(error)) {
      return NextResponse.json({ error: "Server bilan aloqa yo'q. Keyinroq urinib ko'ring." }, { status: 503 })
    }
    logger.error({ err: error }, "Login error")
    return NextResponse.json({ error: "Server xatosi. Keyinroq qayta urinib ko'ring." }, { status: 500 })
  }
}
