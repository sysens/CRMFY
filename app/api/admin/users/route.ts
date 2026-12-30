import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { resolveAppUrl } from "@/lib/server/app-url"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { sendEmail } from "@/lib/server/email"
import { logger } from "@/lib/server/logger"
import { handleApiError } from "@/lib/server/responses"
import { createAdminManagedUser } from "@/lib/server/services/admin/admin-user.service"

function sanitizeText(text: string): string {
  return text.replace(/[<>&"']/g, (char) => {
    const entities: Record<string, string> = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }
    return entities[char] || char
  })
}

const createUserSchema = z.object({
  email: z.string().email("Invalid email format").max(254).transform(e => e.toLowerCase().trim()),
  name: z.string().max(100).optional().nullable(),
  companyName: z.string().max(100).optional().nullable(),
  hasBranches: z.boolean().optional(),
  industry: z.string().trim().max(50).optional(),
  timezone: z.string().trim().max(64).optional(),
  defaultCurrency: z.string().trim().max(3).optional(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await getAuth(req, { applyWorkspaceScope: false })
    if (!auth || !auth.user.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }

    const body = await req.json().catch(() => ({}))
    const parsed = createUserSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const {
      email: sanitizedEmail,
      name: legacyName,
      companyName: rawCompanyName,
      hasBranches,
      ...settingsInput
    } = parsed.data
    // Bazaga asl nom yoziladi: React o'zi escape qiladi, HTML faqat quyidagi emailda escape bo'ladi
    const companyName = (rawCompanyName ?? legacyName)?.trim().slice(0, 100) || null

    let createdUser: { userId: string; magicLinkToken: string }
    try {
      createdUser = await createAdminManagedUser({
        email: sanitizedEmail,
        companyName,
        hasBranches: !!hasBranches,
        ...settingsInput,
      })
    } catch (error) {
      if (error instanceof Error && error.message === "USER_ALREADY_EXISTS") {
        return NextResponse.json({ error: "Foydalanuvchi allaqachon mavjud" }, { status: 400 })
      }
      throw error
    }

    const appUrl = resolveAppUrl(req)
    const magicLink = `${appUrl}/setup-password?token=${createdUser.magicLinkToken}`

    const emailResult = await sendEmail({
      to: sanitizedEmail,
      subject: "Xush kelibsiz! Hisobingizni faollashtiring",
      html: `
          <h1>Sizga CRM tizimi uchun hisob yaratildi</h1>
          <p>Salom ${sanitizeText(companyName || 'foydalanuvchi')},</p>
          <p>Siz tizimga muvaffaqiyatli qo'shildingiz. Parolingizni sozlash va ishni boshlash uchun quyidagi tugmani bosing:</p>
          <a href="${magicLink}" style="display: inline-block; padding: 12px 24px; background-color: #4F46E5; color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">Hisobni sozlash</a>
          <p>Yoki ushbu havolani brauzeringizga nusxalab qo'ying:</p>
          <p>${magicLink}</p>
          <p>Ushbu havola 1 soat davomida amal qiladi.</p>
        `
    })

    if (!emailResult.success) {
      logger.warn({ email: sanitizedEmail, error: emailResult.error }, "Email sending failed")
      return NextResponse.json({
        success: true,
        warning: "Foydalanuvchi yaratildi, lekin email yuborishda xatolik yuz berdi: " + emailResult.error,
        userId: createdUser.userId,
        magicLink
      })
    }

    return NextResponse.json({ success: true, userId: createdUser.userId })
  } catch (error) {
    return handleApiError(error, "Admin user creation")
  }
}
