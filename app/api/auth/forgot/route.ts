import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { createResetToken } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { rateLimit, getIP } from "@/lib/server/rate-limit"

const schema = z.object({
  email: z.string().email(),
})

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  // Rate limiting: 3 requests per hour per IP
  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `forgot-password:${ip}`,
    limit: 3,
    windowSeconds: 3600
  })

  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: `Too many requests. Please try again in ${Math.ceil(limiter.reset / 60)} minutes.` },
      { status: 429 }
    )
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const email = parsed.data.email.toLowerCase()
  const user = await prisma.user.findUnique({ where: { email } })

  if (!user) {
    return NextResponse.json({ ok: true })
  }

  const { token, tokenHash, expiresAt } = createResetToken()

  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  })

  if (process.env.NODE_ENV === "development" && process.env.DEV_RETURN_RESET_TOKEN === "true") {
    return NextResponse.json({ ok: true, resetToken: token })
  }
  
  return NextResponse.json({ ok: true })
}
