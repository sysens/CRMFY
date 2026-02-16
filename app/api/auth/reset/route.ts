import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { clearSessionCookie, hashPassword, hashToken, invalidateAllUserSessions } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"

const schema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
})

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { token, password } = parsed.data
  const tokenHash = hashToken(token)

  const reset = await prisma.passwordResetToken.findFirst({
    where: {
      tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
  })

  if (!reset) {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 400 })
  }

  const passwordHash = await hashPassword(password)

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } })
    await tx.passwordResetToken.update({ where: { id: reset.id }, data: { usedAt: new Date() } })
  })

  await invalidateAllUserSessions(reset.userId)

  const res = NextResponse.json({ ok: true })
  clearSessionCookie(res, req)
  return res
}
