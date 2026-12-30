import { NextRequest, NextResponse } from "next/server"
import { resolveAppUrl } from "@/lib/server/app-url"
import { logger } from "@/lib/server/logger"
import { prisma } from "@/lib/server/db"
import { hashToken } from "@/lib/server/auth"
import { sendEmail } from "@/lib/server/email"
import { updateUserInAllSessions } from "@/lib/server/auth/redis-session"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const token = searchParams.get("token")
  // `next start` ostida req.url localhost bo'ladi — redirect ommaviy manzilga ketishi kerak.
  const appUrl = resolveAppUrl(req)

  if (!token) {
    return NextResponse.redirect(new URL("/login?error=Invalid token", appUrl))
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
    return NextResponse.redirect(new URL("/login?error=Token expired or invalid", appUrl))
  }

  try {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        email: user.pendingEmail,
        pendingEmail: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      },
    })

    // Ochiq sessiyalar keshida eski email qolmasin. Email bazada allaqachon yangilangan —
    // kesh xatosi tasdiqlashni "muvaffaqiyatsiz" qilib ko'rsatmasligi kerak.
    try {
      await updateUserInAllSessions({
        id: updated.id,
        email: updated.email,
        name: updated.name,
        avatarUrl: updated.avatarUrl,
        isAdmin: updated.isAdmin,
        createdAt: updated.createdAt.toISOString(),
      })
    } catch (error) {
      logger.error({ err: error, userId: updated.id }, "Failed to refresh cached sessions after email verification")
    }

    // Hisob egasi o'zgarishni bilmay qolmasligi uchun eski manzilga xabar boradi
    const notice = await sendEmail({
      to: user.email,
      subject: "Kirish emailingiz o'zgartirildi",
      text: "CRMFY hisobingizning kirish emaili o'zgartirildi. Agar buni siz qilmagan bo'lsangiz, darhol administratoringizga murojaat qiling.",
    })
    if (!notice.success) {
      logger.warn({ err: notice.error, userId: updated.id }, "Old address was not notified about the email change")
    }

    return NextResponse.redirect(new URL("/login?verified=success", appUrl))
  } catch (error) {
    logger.error({ err: error }, "Email verification error")
    return NextResponse.redirect(new URL("/login?error=Verification failed", appUrl))
  }
}
