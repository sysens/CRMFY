import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/server/logger"
import { prisma } from "@/lib/server/db"
import { hashToken } from "@/lib/server/auth"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const token = searchParams.get("token")

  if (!token) {
    return NextResponse.redirect(new URL("/login?error=Invalid token", req.url))
  }

  const tokenHash = hashToken(token)

  const user = await prisma.user.findFirst({
    where: {
      emailVerificationToken: tokenHash,
      emailVerificationExpires: {
        gt: new Date(),
      },
    },
  })

  if (!user || !user.pendingEmail) {
    return NextResponse.redirect(new URL("/login?error=Token expired or invalid", req.url))
  }

  try {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        email: user.pendingEmail,
        pendingEmail: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      },
    })

    return NextResponse.redirect(new URL("/dashboard/settings?success=Email tasdiqlandi", req.url))
  } catch (error) {
    logger.error({ err: error }, "Email verification error")
    return NextResponse.redirect(new URL("/login?error=Verification failed", req.url))
  }
}
