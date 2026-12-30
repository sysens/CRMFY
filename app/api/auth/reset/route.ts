import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  clearSessionCookie,
  clearRefreshCookie,
  hashPassword,
  hashToken,
  invalidateAllUserSessions,
  revokeRefreshTokenValue,
} from "@/lib/server/auth"
import { resetLoginAccountLimit } from "@/lib/server/auth/login-rate-limit"
import { validateCsrfToken } from "@/lib/server/csrf"
import { validatePassword } from "@/lib/server/password-policy"
import { checkRateLimit, getIP, getRateLimitHeaders } from "@/lib/server/rate-limit"

const schema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{64}$/i, "Invalid token"),
  password: z.string().min(1).max(128),
})

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "CSRF token noto'g'ri. Sahifani yangilab, qayta urinib ko'ring." }, { status: 403 })
  }

  const ip = getIP(req)
  const ipLimiter = await checkRateLimit(`reset:ip:${ip}`, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
    keyPrefix: "ratelimit:auth:reset:ip",
    onError: "deny",
  })
  const headers = getRateLimitHeaders(ipLimiter)

  if (!ipLimiter.allowed) {
    return NextResponse.json(
      { error: `Juda ko'p urinish. ${ipLimiter.retryAfter || 60} soniyadan keyin qayta urinib ko'ring.` },
      { status: 429, headers }
    )
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const issues = parsed.error.flatten()
    const error = issues.fieldErrors.token
      ? "Havola yaroqsiz yoki muddati o'tgan"
      : "Kiritilgan ma'lumotlar noto'g'ri"
    return NextResponse.json({ error, issues }, { status: 400, headers })
  }

  const { token, password } = parsed.data
  const existingRefreshToken = req.cookies.get("rid")?.value
  const passwordValidation = validatePassword(password)
  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400, headers })
  }

  const tokenHash = hashToken(token)
  const tokenLimiter = await checkRateLimit(`reset:token:${tokenHash}`, {
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
    keyPrefix: "ratelimit:auth:reset:token",
    onError: "deny",
  })

  if (!tokenLimiter.allowed) {
    return NextResponse.json(
      { error: `Juda ko'p urinish. ${tokenLimiter.retryAfter || 60} soniyadan keyin qayta urinib ko'ring.` },
      { status: 429, headers }
    )
  }

  const reset = await prisma.passwordResetToken.findFirst({
    where: {
      tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
  })

  if (!reset) {
    return NextResponse.json({ error: "Havola yaroqsiz yoki muddati o'tgan" }, { status: 400, headers })
  }

  const passwordHash = await hashPassword(password)

  const user = await prisma.$transaction(async (tx: TransactionClient) => {
    // Havola tranzaksiya ichida band qilinadi: bir vaqtda yuborilgan ikkinchi so'rov parolni qayta almashtirmasin
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: reset.id, usedAt: null },
      data: { usedAt: new Date() },
    })
    if (claimed.count !== 1) return null

    const updatedUser = await tx.user.update({
      where: { id: reset.userId },
      data: { passwordHash },
      select: { email: true },
    })
    await tx.session.deleteMany({ where: { userId: reset.userId } })
    await tx.passwordResetToken.deleteMany({
      where: {
        userId: reset.userId,
        id: { not: reset.id },
      },
    })
    // Hisob faollashdi: eski taklif havolasi ishlamasin va a'zo "taklifni kutmoqda" bo'lib ko'rinmasin.
    await tx.onboardingToken.deleteMany({ where: { userId: reset.userId, usedAt: null } })
    return updatedUser
  })

  if (!user) {
    return NextResponse.json({ error: "Havola yaroqsiz yoki muddati o'tgan" }, { status: 400, headers })
  }

  await invalidateAllUserSessions(reset.userId)
  // Eski parol bilan to'lgan login limiti yangi parolni ham bloklab turmasin.
  await resetLoginAccountLimit(user.email)

  const res = NextResponse.json(
    {
      ok: true,
      message: "Parol muvaffaqiyatli yangilandi.",
      redirectTo: "/login?reset=success",
    },
    { headers }
  )
  await revokeRefreshTokenValue(existingRefreshToken)
  clearSessionCookie(res, req)
  clearRefreshCookie(res, req)
  return res
}
