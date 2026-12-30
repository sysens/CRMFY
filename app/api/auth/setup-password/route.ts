import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  createSession,
  hashPassword,
  hashToken,
  setSessionCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
} from "@/lib/server/auth"
import { validatePassword } from "@/lib/server/password-policy"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { getIP, rateLimit, resolveRateLimitOnError } from "@/lib/server/rate-limit"

const setupPasswordSchema = z.object({
  token: z.string("Kirish uchun havola noto'g'ri yoki yo'q.").trim().regex(/^[a-f0-9]{64}$/i, "Kirish uchun havola noto'g'ri yoki yo'q."),
  password: z.string("Parol majburiy").min(1, "Parol majburiy").max(128, "Parol 128 ta belgidan oshmasligi kerak"),
}, "Kiritilgan ma'lumotlar noto'g'ri")

const SETUP_PASSWORD_RATE_LIMIT = 10
const SETUP_PASSWORD_RATE_WINDOW_SECONDS = 15 * 60

interface SetupPasswordResult {
  userId: string
  workspaceId: string | null
  isInvited: boolean
  requiresWorkspace: boolean
}

export async function POST(req: NextRequest) {
  // Client (SetupPasswordClient) fetchWithCsrf orqali yuboradi — u /api/auth/csrf dan
  // token oladi va cookie o'rnatadi, shuning uchun CSRF boshqa auth route'lardagidek majburiy.
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "CSRF token noto'g'ri. Sahifani yangilab, qayta urinib ko'ring." }, { status: 403 })
  }

  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `setup-password:${ip}`,
    limit: SETUP_PASSWORD_RATE_LIMIT,
    windowSeconds: SETUP_PASSWORD_RATE_WINDOW_SECONDS,
    onError: resolveRateLimitOnError("memory-fallback"),
  })
  if (!limiter.isAllowed) {
    const retryAfter = Math.max(1, limiter.reset)
    return NextResponse.json(
      { error: `Juda ko'p urinish. ${retryAfter} soniyadan keyin qayta urinib ko'ring.`, retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  const body = await req.json().catch(() => null)

  const parsed = setupPasswordSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Kiritilgan ma'lumotlar noto'g'ri" }, { status: 400 })
  }

  const { token, password } = parsed.data
  const existingRefreshToken = req.cookies.get("rid")?.value

  const passwordValidation = validatePassword(password)
  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400 })
  }

  const tokenHash = hashToken(token)
  const passwordHash = await hashPassword(password)
  const claimedAt = new Date()

  let setupResult: SetupPasswordResult

  try {
    setupResult = await prisma.$transaction(async (tx: TransactionClient) => {
      const claimed = await tx.onboardingToken.updateMany({
        where: {
          tokenHash,
          usedAt: null,
          expiresAt: { gt: claimedAt },
        },
        data: { usedAt: claimedAt },
      })

      if (claimed.count !== 1) {
        throw new Error("invalid_or_expired_token")
      }

      const onboardingToken = await tx.onboardingToken.findUnique({
        where: { tokenHash },
        select: { userId: true },
      })

      if (!onboardingToken) {
        throw new Error("invalid_or_expired_token")
      }

      await tx.user.update({
        where: { id: onboardingToken.userId },
        data: { passwordHash },
      })

      await tx.session.deleteMany({
        where: { userId: onboardingToken.userId },
      })

      const membership = await tx.workspaceMember.findFirst({
        where: { userId: onboardingToken.userId },
        orderBy: { createdAt: "asc" },
      })

      const workspaceId = membership?.workspaceId ?? null
      const memberCount = workspaceId
        ? await tx.workspaceMember.count({
            where: { workspaceId },
          })
        : 0

      return {
        userId: onboardingToken.userId,
        workspaceId,
        isInvited: memberCount > 1,
        requiresWorkspace: !workspaceId,
      }
    })
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_or_expired_token") {
      return NextResponse.json({ error: "Havola yaroqsiz yoki muddati o'tgan" }, { status: 400 })
    }

    logger.error({ err: error }, "Failed to finalize setup-password")
    return NextResponse.json({ error: "Parolni o'rnatishda xatolik yuz berdi" }, { status: 500 })
  }

  // Sessiya tranzaksiyadan tashqarida, umumiy createSession() orqali yaratiladi:
  // 32-baytli tasodifiy ID, Redis + DB, va eski sessiyalar/refresh tokenlar bekor qilinadi.
  let session: { id: string; expiresAt: Date }
  try {
    const sessionResult = await createSession(setupResult.userId, setupResult.workspaceId, req, {
      invalidateExisting: true,
    })
    session = sessionResult.session
  } catch (error) {
    logger.error({ err: error, userId: setupResult.userId }, "Failed to create session after setup-password")
    return NextResponse.json(
      { error: "Parol o'rnatildi, lekin sessiya yaratilmadi. Iltimos, tizimga qayta kiring." },
      { status: 500 }
    )
  }

  const res = NextResponse.json({
    success: true,
    userId: setupResult.userId,
    isInvited: setupResult.isInvited,
    requiresWorkspace: setupResult.requiresWorkspace,
  })

  try {
    await revokeRefreshTokenValue(existingRefreshToken)
  } catch (err) {
    logger.warn({ err, userId: setupResult.userId }, "Failed to revoke stale refresh token during setup-password")
  }

  setSessionCookie(res, session.id, session.expiresAt, req)
  clearRefreshCookie(res, req)
  return res
}
