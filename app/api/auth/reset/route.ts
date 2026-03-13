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
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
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
      { error: `Too many requests. Please try again in ${ipLimiter.retryAfter || 60} seconds.` },
      { status: 429, headers }
    )
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400, headers })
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
      { error: `Too many attempts. Please try again in ${tokenLimiter.retryAfter || 60} seconds.` },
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
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 400, headers })
  }

  const passwordHash = await hashPassword(password)

  await prisma.$transaction(async (tx: TransactionClient) => {
    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } })
    await tx.passwordResetToken.update({ where: { id: reset.id }, data: { usedAt: new Date() } })
    await tx.passwordResetToken.deleteMany({
      where: {
        userId: reset.userId,
        id: { not: reset.id },
      },
    })
  })

  await invalidateAllUserSessions(reset.userId)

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
