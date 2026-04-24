import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  createSession,
  hashPassword,
  hashToken,
  sessionExpiry,
  setSessionCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
} from "@/lib/server/auth"
import { validatePassword } from "@/lib/server/password-policy"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"

const setupPasswordSchema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{64}$/i, "Kirish uchun havola noto'g'ri yoki yo'q."),
  password: z.string().min(1, "Parol majburiy").max(128),
})

function resolveIpAddress(req: NextRequest): string {
  const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  const realIp = req.headers.get("x-real-ip")?.trim()
  return forwardedFor || realIp || "unknown"
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  
  const parsed = setupPasswordSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message || "Invalid body" }, { status: 400 })
  }

  const { token, password } = parsed.data
  const existingRefreshToken = req.cookies.get("rid")?.value

  // Magic link orqali keladigan so'rovda CSRF cookie bo'lmasligi mumkin.
  // Token borligi endpointni himoya qiladi, shuning uchun CSRF bo'lmasa bloklamaymiz.
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid && csrf.reason !== 'missing_header' && csrf.reason !== 'missing_cookie') {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const passwordValidation = validatePassword(password)
  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400 })
  }

  const tokenHash = hashToken(token)
  const passwordHash = await hashPassword(password)
  const claimedAt = new Date()
  const ipAddress = resolveIpAddress(req)
  const userAgent = req.headers.get("user-agent")

interface SetupPasswordResult {
  userId: string
  isInvited: boolean
  requiresWorkspace: boolean
  sessionId: string
  sessionExpiresAt: Date
}

interface SessionCreationFallbackResult {
  session: {
    id: string
    expiresAt: Date
  }
}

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
      })

      const workspaceId = membership?.workspaceId ?? null
      const memberCount = workspaceId
        ? await tx.workspaceMember.count({
            where: { workspaceId },
          })
        : 0

      const session = typeof tx.session.create === "function"
        ? await tx.session.create({
            data: {
              userId: onboardingToken.userId,
              workspaceId,
              expiresAt: sessionExpiry(),
              ipAddress,
              userAgent,
            },
            select: {
              id: true,
              expiresAt: true,
            },
          })
        : await createSession(onboardingToken.userId, workspaceId, req, {
            invalidateExisting: true,
          }).then((result: SessionCreationFallbackResult) => ({
            id: result.session.id,
            expiresAt: result.session.expiresAt,
          }))

      return {
        userId: onboardingToken.userId,
        isInvited: memberCount > 1,
        requiresWorkspace: !workspaceId,
        sessionId: session.id,
        sessionExpiresAt: session.expiresAt,
      }
    })
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_or_expired_token") {
      return NextResponse.json({ error: "Havola yaroqsiz yoki muddati o'tgan" }, { status: 400 })
    }

    logger.error({ err: error }, "Failed to finalize setup-password")
    return NextResponse.json({ error: "Parolni o'rnatishda xatolik yuz berdi" }, { status: 500 })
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

  setSessionCookie(res, setupResult.sessionId, setupResult.sessionExpiresAt, req)
  clearRefreshCookie(res, req)
  return res
}
