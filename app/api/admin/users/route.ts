import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { resolveAppUrl } from "@/lib/server/app-url"
import { getAuth, createResetToken, hashPassword } from "@/lib/server/auth"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { validateCsrfToken } from "@/lib/server/csrf"
import { sendEmail } from "@/lib/server/email"
import { logger } from "@/lib/server/logger"
import { handleApiError } from "@/lib/server/responses"
import crypto from "crypto"

function sanitizeText(text: string): string {
  return text.replace(/[<>&"']/g, (char) => {
    const entities: Record<string, string> = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }
    return entities[char] || char
  })
}

const createUserSchema = z.object({
  email: z.string().email("Invalid email format").max(254).transform(e => e.toLowerCase().trim()),
  name: z.string().max(100).optional().nullable(),
  hasBranches: z.boolean().optional(),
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

    const { email: sanitizedEmail, name: rawName, hasBranches } = parsed.data
    const name = rawName ? sanitizeText(rawName.slice(0, 100)) : null

    const existingUser = await prisma.user.findUnique({
      where: { email: sanitizedEmail }
    })

    if (existingUser) {
      return NextResponse.json({ error: "Foydalanuvchi allaqachon mavjud" }, { status: 400 })
    }

    const dummyPassword = crypto.randomBytes(32).toString('hex')
    const passwordHash = await hashPassword(dummyPassword)

    const user = await prisma.user.create({
      data: {
        email: sanitizedEmail,
        name,
        passwordHash,
        isAdmin: false
      }
    })

    const workspace = await prisma.workspace.create({
      data: {
        name: name ? `${name}'s Workspace` : "My Workspace",
        hasBranches: !!hasBranches,
        trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      }
    })

    const adminRole = await ensureWorkspaceAdminRole(workspace.id)
    await prisma.workspaceMember.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        role: 'admin',
        customRoleId: adminRole.id,
      }
    })

    const { token, tokenHash, expiresAt } = createResetToken(60)

    await prisma.onboardingToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt
      }
    })

    const appUrl = resolveAppUrl(req)
    const magicLink = `${appUrl}/setup-password?token=${token}`

    const emailResult = await sendEmail({
      to: sanitizedEmail,
      subject: "Xush kelibsiz! Hisobingizni faollashtiring",
      html: `
          <h1>Sizga CRM tizimi uchun hisob yaratildi</h1>
          <p>Salom ${sanitizeText(name || 'foydalanuvchi')},</p>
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
        userId: user.id,
        magicLink
      })
    }

    return NextResponse.json({ success: true, userId: user.id })
  } catch (error) {
    return handleApiError(error, "Admin user creation")
  }
}
