import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { resolveAppUrl } from "@/lib/server/app-url"
import {
  getAuth,
  sanitizeAuth,
  clearSessionCookie,
  hashPassword,
  createResetToken,
  verifyPassword,
  getDummyPasswordHash,
  invalidateOtherUserSessions,
} from "@/lib/server/auth"
import { updateSessionUser } from "@/lib/server/auth/redis-session"
import { validateCsrfToken } from "@/lib/server/csrf"
import { validatePassword } from "@/lib/server/password-policy"
import { rateLimit, resolveRateLimitOnError } from "@/lib/server/rate-limit"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { readUserDashboardConfig, toUserDashboardConfigJson } from "@/lib/server/user-dashboard-config"
import { normalizePublicFileUrl } from "@/lib/server/storage"
import { normalizeAccentColor } from "@/lib/theme/accent-colors"
import { EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE, isAllowedEmailDomain } from "@/lib/email-validation"
import { sendEmail } from "@/lib/server/email"
import { handleApiError, unauthorized, badRequest, jsonSuccess } from "@/lib/server/responses"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { logger } from "@/lib/server/logger"

const dashboardLayoutItemSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().max(100),
  visible: z.boolean(),
})

const dashboardBackgroundImageSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(255),
  size: z.number().int().nonnegative().max(10 * 1024 * 1024),
  type: z.enum(["image/jpeg", "image/png"]),
  url: z.string().min(1).max(500),
  uploadedAt: z.string().datetime(),
})

const userDashboardConfigPatchSchema = z.object({
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  backgroundImageUrl: z.string().min(1).max(500).nullable().optional(),
  backgroundGalleryImages: z.array(dashboardBackgroundImageSchema).max(60).optional(),
  layout: z.array(dashboardLayoutItemSchema).max(50).optional(),
})

const updateMeSchema = z.object({
  name: z.string().max(100).optional(),
  email: z.string().email().max(254).optional(),
  password: z.string().min(1).max(128).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  avatarUrl: z.string().url().max(500).optional().nullable(),
  kanbanSettings: z.record(z.unknown()).optional(),
  dashboardConfig: userDashboardConfigPatchSchema.optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    const res = NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    clearSessionCookie(res, req)
    return res
  }

  const workspaceId = auth.workspace?.id ?? null
  const [user, workspaceSettings] = await Promise.all([
    prisma.user.findUnique({
      where: { id: auth.user.id },
      select: { dashboardConfig: true },
    }),
    workspaceId
      ? getWorkspaceSettings(workspaceId).catch((error) => {
          logger.warn({ err: error, workspaceId }, "[me] workspace settings unavailable")
          return null
        })
      : Promise.resolve(null),
  ])
  const sanitized = sanitizeAuth(auth)

  return jsonSuccess({
    ...sanitized,
    workspaceSettings,
    user: {
      ...sanitized.user,
      dashboardConfig: readUserDashboardConfig(user?.dashboardConfig),
    },
  })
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

    const { name, email, password, currentPassword, avatarUrl, kanbanSettings } = parsed.data
    const dashboardConfig = parsed.data.dashboardConfig
      ? {
          ...parsed.data.dashboardConfig,
          ...(parsed.data.dashboardConfig.accentColor !== undefined
            ? { accentColor: parsed.data.dashboardConfig.accentColor ? normalizeAccentColor(parsed.data.dashboardConfig.accentColor) : null }
            : {}),
          ...(parsed.data.dashboardConfig.backgroundImageUrl !== undefined
            ? { backgroundImageUrl: normalizePublicFileUrl(parsed.data.dashboardConfig.backgroundImageUrl) }
            : {}),
          ...(parsed.data.dashboardConfig.backgroundGalleryImages
            ? {
                backgroundGalleryImages: parsed.data.dashboardConfig.backgroundGalleryImages.map((image) => ({
                  ...image,
                  url: normalizePublicFileUrl(image.url) ?? image.url,
                })),
              }
            : {}),
        }
      : undefined

    const data: Record<string, string | object | null | undefined> = {}
    if (name !== undefined) data.name = name
    if (avatarUrl !== undefined) data.avatarUrl = avatarUrl
    if (kanbanSettings !== undefined) data.kanbanSettings = kanbanSettings
    if (password) {
      // Parolni o'zgartirish uchun joriy parol majburiy (o'g'irlangan sessiya bilan
      // hisobni egallab olishning oldini oladi) va umumiy parol siyosati qo'llanadi.
      if (!currentPassword) {
        return badRequest("Joriy parolni kiriting")
      }

      const attemptLimiter = await rateLimit({
        key: `me-password-change:${auth.user.id}`,
        limit: 5,
        windowSeconds: 15 * 60,
        onError: resolveRateLimitOnError("memory-fallback"),
      })
      if (!attemptLimiter.isAllowed) {
        return NextResponse.json(
          { error: `Juda ko'p urinish. ${attemptLimiter.reset} soniyadan keyin qayta urinib ko'ring.` },
          { status: 429, headers: { "Retry-After": String(Math.max(1, attemptLimiter.reset)) } }
        )
      }

      const passwordValidation = validatePassword(password)
      if (!passwordValidation.valid) {
        return badRequest(passwordValidation.error ?? "Parol xavfsizlik talablariga javob bermaydi")
      }

      const currentUser = await prisma.user.findUnique({
        where: { id: auth.user.id },
        select: { passwordHash: true },
      })
      const currentPasswordOk = await verifyPassword(
        currentPassword,
        currentUser?.passwordHash || (await getDummyPasswordHash())
      )
      if (!currentUser || !currentPasswordOk) {
        return badRequest("Joriy parol noto'g'ri")
      }

      data.passwordHash = await hashPassword(password)
    }

    let emailVerificationSent = false
    if (email !== undefined && email !== auth.user.email) {
      const normalizedEmail = email.toLowerCase()

      if (!isAllowedEmailDomain(normalizedEmail)) {
        return badRequest(EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE)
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
      if (dashboardConfig !== undefined) {
        const currentUser = await tx.user.findUnique({
          where: { id: auth.user.id },
          select: { dashboardConfig: true },
        })
        const currentConfig = readUserDashboardConfig(currentUser?.dashboardConfig)
        data.dashboardConfig = toUserDashboardConfigJson({
          ...currentConfig,
          ...dashboardConfig,
        })
      }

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

    if (password) {
      // DB tranzaksiyasi boshqa DB sessiyalarni o'chirdi; Redis sessiyalar va refresh
      // tokenlar ham (joriy sessiya/qurilmadan tashqari) bekor qilinadi.
      await invalidateOtherUserSessions(auth.user.id, auth.session.id, {
        keepRefreshToken: req.cookies.get("rid")?.value ?? null,
      })
    }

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
        dashboardConfig: readUserDashboardConfig(updatedUser.dashboardConfig),
      },
      emailVerificationSent
    })
  } catch (error) {
    return handleApiError(error, "me.update")
  }
}
