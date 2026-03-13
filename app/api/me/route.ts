import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { resolveAppUrl } from "@/lib/server/app-url"
import { getAuth, sanitizeAuth, clearSessionCookie, hashPassword, createResetToken } from "@/lib/server/auth"
import { updateSessionUser } from "@/lib/server/auth/redis-session"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { isAllowedEmailDomain } from "@/lib/email-validation"
import { sendEmail } from "@/lib/server/email"
import { handleApiError, unauthorized, badRequest, jsonSuccess } from "@/lib/server/responses"

const updateMeSchema = z.object({
  name: z.string().max(100).optional(),
  email: z.string().email().max(254).optional(),
  password: z.string().min(8).max(128).optional(),
  avatarUrl: z.string().url().max(500).optional().nullable(),
  kanbanSettings: z.record(z.unknown()).optional(),
  dashboardConfig: z.record(z.unknown()).optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    const res = NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    clearSessionCookie(res, req)
    return res
  }

  return jsonSuccess(sanitizeAuth(auth))
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return unauthorized()
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
    const rawBody = await req.json().catch(() => null)
    const parsed = updateMeSchema.safeParse(rawBody)

    if (!parsed.success) {
      return badRequest("Invalid body")
    }

    const { name, email, password, avatarUrl, kanbanSettings, dashboardConfig } = parsed.data

    const data: Record<string, string | object | null | undefined> = {}
    if (name !== undefined) data.name = name
    if (avatarUrl !== undefined) data.avatarUrl = avatarUrl
    if (kanbanSettings !== undefined) data.kanbanSettings = kanbanSettings
    if (dashboardConfig !== undefined) data.dashboardConfig = dashboardConfig
    if (password) {
      data.passwordHash = await hashPassword(password)
    }

    let emailVerificationSent = false
    if (email !== undefined && email !== auth.user.email) {
      const normalizedEmail = email.toLowerCase()

      if (!isAllowedEmailDomain(normalizedEmail)) {
        return badRequest("Faqat gmail.com, mail.ru va duck.com emaillari qabul qilinadi.")
      }

      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } })
      if (existing) {
        return badRequest("Email already in use")
      }

      const { token, tokenHash, expiresAt } = createResetToken(60)

      await prisma.user.update({
        where: { id: auth.user.id },
        data: {
          pendingEmail: normalizedEmail,
          emailVerificationToken: tokenHash,
          emailVerificationExpires: expiresAt,
        }
      })

      const appUrl = resolveAppUrl(req)
      const verifyLink = `${appUrl}/api/auth/verify-email?token=${token}`

      await sendEmail({
        to: normalizedEmail,
        subject: "Email manzilingizni tasdiqlang",
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #111827;">Salom!</h2>
            <p style="color: #4b5563; line-height: 1.5;">
              Siz CRM tizimidagi email manzilingizni o'zgartirmoqchisiz. 
              O'zgarishni tasdiqlash uchun quyidagi tugmani bosing:
            </p>
            <div style="margin: 30px 0; text-align: center;">
              <a href="${verifyLink}" style="background-color: #4f46e5; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                Emailni tasdiqlash
              </a>
            </div>
            <p style="color: #9ca3af; font-size: 14px;">
              Ushbu havola 1 soat davomida amal qiladi.
            </p>
          </div>
        `
      })

      emailVerificationSent = true
    }

    const updatedUser = await prisma.$transaction(async (tx: TransactionClient) => {
      const user = await tx.user.update({
        where: { id: auth.user.id },
        data,
      })

      if (password) {
        await tx.session.deleteMany({
          where: {
            userId: auth.user.id,
            id: { not: auth.session.id }
          }
        })
      }

      return user
    })

    await updateSessionUser(auth.session.id, {
      id: updatedUser.id,
      email: updatedUser.email,
      name: updatedUser.name,
      avatarUrl: updatedUser.avatarUrl,
      isAdmin: updatedUser.isAdmin,
      createdAt: updatedUser.createdAt.toISOString(),
    })

    return jsonSuccess({
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        name: updatedUser.name,
        avatarUrl: updatedUser.avatarUrl,
        isAdmin: updatedUser.isAdmin,
      },
      emailVerificationSent
    })
  } catch (error) {
    return handleApiError(error, "me.update")
  }
}
