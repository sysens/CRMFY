import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { hashPassword, setSessionCookie, createSession, clearRefreshCookie, revokeRefreshTokenValue } from "@/lib/server/auth"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE, isAllowedEmailDomain } from "@/lib/email-validation"
import { validatePassword } from "@/lib/server/password-policy"
import { rateLimit, getIP } from "@/lib/server/rate-limit"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { logger } from "@/lib/server/logger"
import { Role } from "@/lib/shared/workspace-role"
import { buildWorkspaceSettingsData, ensureIndustryDefaultPipeline } from "@/lib/server/workspace-provisioning"

// Email ro'yxatdan o'tganini oshkor qilmaslik uchun umumiy xabar (user enumeration).
const REGISTRATION_FAILED_MESSAGE =
  "Ro'yxatdan o'tib bo'lmadi. Agar hisobingiz bo'lsa, tizimga kiring yoki parolni tiklang."

const schema = z.object({
  email: z.string().transform((val) => val.trim().toLowerCase()).pipe(z.string().email()),
  password: z.string().min(1).max(128),
  name: z.string("Ismingizni kiriting").trim().min(1, "Ismingizni kiriting").max(120, "Ism 120 ta belgidan oshmasin").optional(),
  workspaceName: z
    .string("Kompaniya nomini kiriting")
    .trim()
    .min(1, "Kompaniya nomini kiriting")
    .max(120, "Kompaniya nomi 120 ta belgidan oshmasin")
    .optional(),
  industry: z.string().trim().max(50).optional(),
  defaultCurrency: z.string().trim().max(3).optional(),
  timezone: z.string().trim().max(64).optional(),
  locale: z.string().trim().max(5).optional(),
  country: z.string().trim().max(2).optional(),
})

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "CSRF token noto'g'ri. Sahifani yangilab, qayta urinib ko'ring." }, { status: 403 })
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const issues = parsed.error.flatten()
    const error = issues.fieldErrors.name?.[0] ?? issues.fieldErrors.workspaceName?.[0] ?? "Kiritilgan ma'lumotlar noto'g'ri"
    return NextResponse.json({ error, issues }, { status: 400 })
  }

  const { email, password, name, workspaceName, ...workspaceSettingsInput } = parsed.data
  const normalizedEmail = email // Already normalized by schema
  const existingRefreshToken = req.cookies.get("rid")?.value

  const passwordValidation = validatePassword(password)

  if (!passwordValidation.valid) {
    return NextResponse.json({ error: passwordValidation.error }, { status: 400 })
  }
  
  if (!isAllowedEmailDomain(normalizedEmail)) {
    return NextResponse.json({ error: EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE }, { status: 400 })
  }

  // Formadagi xatolar limitni sarflamaydi: faqat bazaga yetib boradigan urinishlar sanaladi
  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `register:${ip}`,
    limit: 3,
    windowSeconds: 3600,
    onError: "deny",
  })

  if (!limiter.isAllowed) {
    const response = NextResponse.json(
      { error: `Juda ko'p urinish. ${Math.ceil(limiter.reset / 60)} daqiqadan keyin qayta urinib ko'ring.` },
      { status: 429, headers: { 'Retry-After': limiter.reset.toString() } }
    )
    return response
  }

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } })

  if (existing) {
    return NextResponse.json({ error: REGISTRATION_FAILED_MESSAGE }, { status: 400 })
  }

  const passwordHash = await hashPassword(password)
  const workspaceLabel = workspaceName || "My Workspace"
  const trialEndsAt = new Date()
  trialEndsAt.setDate(trialEndsAt.getDate() + 14)

  let user, workspace, membership
  try {
    const result = await prisma.$transaction(async (tx: TransactionClient) => {
      const user = await tx.user.create({ data: { email: normalizedEmail, passwordHash, name } })
      const settingsData = buildWorkspaceSettingsData(workspaceSettingsInput)
      const workspace = await tx.workspace.create({ data: { name: workspaceLabel, trialEndsAt, ...settingsData } })
      const adminRole = await ensureWorkspaceAdminRole(workspace.id, tx)
      const membership = await tx.workspaceMember.create({
        data: { workspaceId: workspace.id, userId: user.id, role: Role.admin, customRoleId: adminRole.id },
      })
      await ensureIndustryDefaultPipeline(tx, workspace.id, settingsData.industry)
      return { user, workspace, membership }
    })
    user = result.user
    workspace = result.workspace
    membership = result.membership
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: REGISTRATION_FAILED_MESSAGE }, { status: 409 })
    }
    logger.error({ err: error }, "Registration failed")
    return NextResponse.json({ error: "Server xatosi. Keyinroq qayta urinib ko'ring." }, { status: 500 })
  }

  const userAgent = req.headers.get("user-agent")
  try {
    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "user",
      entityId: user.id,
      userId: user.id,
      workspaceId: workspace.id,
      ipAddress: ip,
      userAgent,
      payload: { email: user.email, name: user.name }
    })
  } catch (auditError) {
    // Fail-open: registration must succeed even if audit logging is unavailable.
    logger.warn({ err: auditError, userId: user.id, workspaceId: workspace.id }, "Registration audit log failed")
  }

  let sessionResult: Awaited<ReturnType<typeof createSession>>
  try {
    sessionResult = await createSession(user.id, workspace.id, req, { invalidateExisting: false })
  } catch (error) {
    logger.error({ err: error, userId: user.id }, "Failed to create session after registration")
    return NextResponse.json(
      { error: "Hisob yaratildi, lekin tizimga avtomatik kirib bo'lmadi. Login sahifasidan kiring." },
      { status: 500 }
    )
  }

  const res = NextResponse.json({
    user: { id: user.id, email: user.email, name: user.name, isAdmin: user.isAdmin },
    workspace: { id: workspace.id, name: workspace.name, trialEndsAt: workspace.trialEndsAt },
    membership: { role: membership.role, customRoleName: "admin", displayRole: "admin" },
  })

  try {
    await revokeRefreshTokenValue(existingRefreshToken)
  } catch (error) {
    logger.warn({ err: error, userId: user.id }, "Failed to revoke stale refresh token during registration")
  }

  setSessionCookie(res, sessionResult.session.id, sessionResult.session.expiresAt, req)
  clearRefreshCookie(res, req)
  return res
}
