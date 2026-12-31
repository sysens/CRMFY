import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { resolveAppUrl } from "@/lib/server/app-url"
import { hashPassword, createResetToken, deleteSession, switchWorkspace } from "@/lib/server/auth"
import {
  ensureCustomRole,
  ensureWorkspaceAdminRole,
  evaluateMemberRemoval,
  evaluateMemberRoleChange,
  findCustomRoleByName,
  isAdminRoleName,
  isLegacyReservedRoleName,
} from "@/lib/server/custom-roles"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, recordAuditLog } from "@/lib/server/audit-logger"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { hasResendConfig, sendEmail, type SendEmailInput } from "@/lib/server/email"
import { sendWorkspaceEmail } from "@/lib/server/workspace-email"
import { EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE, isAllowedEmailDomain } from "@/lib/email-validation"
import { logger } from "@/lib/server/logger"
import { handleApiError } from "@/lib/server/responses"
import { orgStructureService, type OrgUnitRecord } from "@/lib/server/services"
import { buildEligibleOwnerWhere } from "@/lib/server/services/deal/owner-eligibility"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { ROLE_VALUES, Role, type WorkspaceRole } from "@/lib/shared/workspace-role"
import crypto from "crypto"

type WorkspaceMemberUserRow = {
  id: string
  email: string
  name: string | null
}

type WorkspaceMemberNamedRow = {
  id: string
  name: string
}

type WorkspaceMemberOrgUnitRow = {
  id: string
  name: string
  type: string
  parentId: string | null
}

type WorkspaceMemberCustomRoleRow = {
  id: string
  name: string
  description: string | null
  isDefault: boolean
}

type WorkspaceMemberListRow = {
  id: string
  workspaceId: string
  userId: string
  role: WorkspaceRole
  customRoleId: string | null
  branchId: string | null
  departmentId: string | null
  orgUnitId: string | null
  user: WorkspaceMemberUserRow
  branch: WorkspaceMemberNamedRow | null
  department: WorkspaceMemberNamedRow | null
  orgUnit: WorkspaceMemberOrgUnitRow | null
  customRole: WorkspaceMemberCustomRoleRow | null
}

const INVITE_TOKEN_TTL_MINUTES = 24 * 60
const INVITE_EMAIL_FAILED_MESSAGES = {
  notConfigured:
    "Taklif yuborilmadi: email yuborish sozlanmagan. Sozlamalar → Messengerlar → Email SMTP bo'limida email ulang yoki serverda RESEND_API_KEY va RESEND_FROM ni kiriting.",
  notSent:
    "Taklif emailini yuborib bo'lmadi. Avval email manzili to'g'ri yozilganini, keyin pochta sozlamalarini tekshirib, qayta urinib ko'ring.",
}

const memberInclude = {
  user: {
    select: {
      id: true,
      email: true,
      name: true,
    },
  },
  branch: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
  customRole: { select: { id: true, name: true, description: true, isDefault: true } },
} as const

/** Route ichidagi kutilgan (biznes/validatsiya) xatolari — 4xx/5xx status bilan qaytariladi. */
class MemberRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message)
    this.name = "MemberRequestError"
  }
}

function memberErrorResponse(error: unknown, context: string) {
  if (error instanceof MemberRequestError) {
    return NextResponse.json(
      { error: error.message, ...(error.code ? { code: error.code } : {}) },
      { status: error.status }
    )
  }
  return handleApiError(error, context)
}

function escapeHtml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      "\"": "&quot;",
      "'": "&#39;",
    }
    return entities[char] || char
  })
}

function sanitizeCustomRoleForResponse<T extends { customRoleId?: string | null; customRole?: { name?: string | null } | null }>(
  member: T
): T {
  if (!isLegacyReservedRoleName(member.customRole?.name)) {
    return member
  }

  return {
    ...member,
    customRoleId: null,
    customRole: null,
  }
}

const roleInputSchema = z.union([
  z.enum(ROLE_VALUES),
  z.object({
    type: z.enum(ROLE_VALUES),
    customRoleId: z.string().optional().nullable(),
    customRoleName: z
      .string()
      .trim()
      .min(1, "Yangi rol nomini kiriting")
      .max(50, "Rol nomi 50 ta belgidan oshmasin")
      .optional()
      .nullable(),
  }),
])

const addMemberSchema = z.object({
  email: z
    .string({ error: "Email manzilini kiriting" })
    .email("Email manzili noto'g'ri yozilgan")
    .max(254, "Email manzili juda uzun")
    .transform(e => e.toLowerCase().trim()),
  role: roleInputSchema,
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  orgUnitId: z.string().optional().nullable(),
})

const updateMemberSchema = z.object({
  memberId: z.string().min(1, "Xodim tanlanmagan"),
  role: roleInputSchema.optional(),
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  orgUnitId: z.string().optional().nullable(),
})

const memberQuerySchema = z.object({
  purpose: z.enum(["mentions", "deal_owner", "lead_owner"]).optional(),
  roleNames: z.string().trim().optional(),
  orgUnitId: z.string().trim().optional(),
})

type MembershipAssignmentInput = {
  branchId?: string | null
  departmentId?: string | null
  orgUnitId?: string | null
}

type ResolvedMembershipAssignment = {
  branchId: string | null
  departmentId: string | null
  orgUnitId: string | null
}

/** Rol tayinlash rejasi — hech qanday yozuvsiz (validatsiya bosqichida) aniqlanadi. */
type RoleAssignmentPlan =
  | { kind: "admin" }
  | { kind: "existing"; customRoleId: string }
  | { kind: "create"; name: string }

async function planRoleAssignment(
  workspaceId: string,
  roleInput: z.infer<typeof roleInputSchema>
): Promise<RoleAssignmentPlan> {
  if (typeof roleInput === "string") {
    if (roleInput === Role.admin) {
      return { kind: "admin" }
    }
    throw new MemberRequestError(400, "Rol tanlanmagan")
  }

  if (roleInput.type === Role.admin) {
    return { kind: "admin" }
  }

  if (roleInput.customRoleId) {
    const existingRole = await prisma.customRole.findFirst({
      where: { id: roleInput.customRoleId, workspaceId },
      select: { id: true, name: true },
    })
    if (!existingRole) {
      throw new MemberRequestError(400, "Tanlangan rol topilmadi. Sahifani yangilab, rolni qayta tanlang.")
    }
    if (isAdminRoleName(existingRole.name)) {
      return { kind: "admin" }
    }
    if (isLegacyReservedRoleName(existingRole.name)) {
      throw new MemberRequestError(400, "Bu rolni biriktirib bo'lmaydi")
    }
    return { kind: "existing", customRoleId: existingRole.id }
  }

  if (roleInput.customRoleName) {
    if (isAdminRoleName(roleInput.customRoleName)) {
      return { kind: "admin" }
    }
    if (isLegacyReservedRoleName(roleInput.customRoleName)) {
      throw new MemberRequestError(400, "Bu rol nomi tizim uchun band. Boshqa nom kiriting.")
    }

    const existingRole = await findCustomRoleByName(workspaceId, roleInput.customRoleName)
    if (existingRole) {
      if (isAdminRoleName(existingRole.name)) {
        return { kind: "admin" }
      }
      if (isLegacyReservedRoleName(existingRole.name)) {
        throw new MemberRequestError(400, "Bu rolni biriktirib bo'lmaydi")
      }
      return { kind: "existing", customRoleId: existingRole.id }
    }

    return { kind: "create", name: roleInput.customRoleName }
  }

  throw new MemberRequestError(400, "Rol tanlanmagan")
}

async function applyRolePlan(
  workspaceId: string,
  plan: RoleAssignmentPlan,
  tx: TransactionClient
): Promise<{ role: WorkspaceRole; customRoleId: string }> {
  if (plan.kind === "admin") {
    const adminRole = await ensureWorkspaceAdminRole(workspaceId, tx)
    return { role: Role.admin, customRoleId: adminRole.id }
  }

  if (plan.kind === "existing") {
    return { role: Role.custom, customRoleId: plan.customRoleId }
  }

  const createdRole = await ensureCustomRole(
    workspaceId,
    {
      name: plan.name,
      template: "view",
    },
    tx
  )
  return { role: Role.custom, customRoleId: createdRole.id }
}

/**
 * So'rov yuboruvchining keshlanmagan a'zoligi. Admin huquqi sessiya keshidan emas,
 * bazadagi joriy holatdan aniqlanadi (rol yaqinda o'zgargan bo'lishi mumkin).
 */
async function resolveActorMembership(auth: AuthenticatedContext) {
  return prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: auth.workspace.id,
        userId: auth.user.id,
      },
    },
    select: { id: true, role: true },
  })
}

/**
 * Admin roli berish/olib qo'yish va o'z rolini o'zgartirish siyosatini tekshiradi,
 * yangi rol yaratish uchun esa rollarni boshqarish (settings:edit) huquqini talab qiladi.
 */
async function assertRoleAssignmentAllowed(
  auth: AuthenticatedContext,
  input: {
    actorIsWorkspaceAdmin: boolean
    isSelf: boolean
    currentRoleIsAdmin: boolean
    plan: RoleAssignmentPlan
  }
) {
  const decision = evaluateMemberRoleChange({
    actorIsWorkspaceAdmin: input.actorIsWorkspaceAdmin,
    isSelf: input.isSelf,
    currentRoleIsAdmin: input.currentRoleIsAdmin,
    nextRoleIsAdmin: input.plan.kind === "admin",
  })
  if (!decision.allowed) {
    throw new MemberRequestError(decision.status, decision.reason, "ROLE_ASSIGNMENT_FORBIDDEN")
  }

  if (input.plan.kind === "create" && !(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    throw new MemberRequestError(
      403,
      "Yangi rol yaratish uchun \"Sozlamalarni tahrirlash\" huquqi kerak",
      "ROLE_ASSIGNMENT_FORBIDDEN"
    )
  }
}

/** Bo'limning o'zida filial yozuvi yo'q: uning filiali yuqori bo'g'ini */
async function resolveUnitBranchId(workspaceId: string, orgUnit: OrgUnitRecord): Promise<string | null> {
  if (orgUnit.type !== "DEPARTMENT" || !orgUnit.parentId) return orgUnit.compatibility.branchId
  const parent = await orgStructureService.getById(workspaceId, orgUnit.parentId)
  return parent?.compatibility.branchId ?? null
}

async function resolveMembershipAssignment(
  workspaceId: string,
  input: MembershipAssignmentInput
): Promise<ResolvedMembershipAssignment> {
  if (input.orgUnitId !== undefined) {
    if (input.orgUnitId) {
      const orgUnit = await orgStructureService.getById(workspaceId, input.orgUnitId)
      if (!orgUnit) {
        throw new MemberRequestError(400, "Bo'lim topilmadi")
      }

      return {
        branchId: await resolveUnitBranchId(workspaceId, orgUnit),
        departmentId: orgUnit.compatibility.departmentId,
        orgUnitId: orgUnit.id,
      }
    }

    const rootOrgUnitId = await orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
    return {
      branchId: null,
      departmentId: null,
      orgUnitId: rootOrgUnitId,
    }
  }

  const branchId = input.branchId ?? null
  const departmentId = input.departmentId ?? null
  const orgUnitId = await orgStructureService.resolveMembershipOrgUnitId(
    workspaceId,
    branchId,
    departmentId
  )
  const departmentUnit =
    departmentId && !branchId && orgUnitId ? await orgStructureService.getById(workspaceId, orgUnitId) : null

  return {
    branchId: departmentUnit ? await resolveUnitBranchId(workspaceId, departmentUnit) : branchId,
    departmentId,
    orgUnitId,
  }
}

async function assertBranchAndDepartment(
  workspaceId: string,
  branchId: string | null | undefined,
  departmentId: string | null | undefined
) {
  if (branchId) {
    const branch = await prisma.branch.findFirst({
      where: { id: branchId, workspaceId },
      select: { id: true },
    })
    if (!branch) {
      throw new MemberRequestError(400, "Filial topilmadi")
    }
  }
  if (departmentId) {
    const department = await prisma.department.findFirst({
      where: {
        id: departmentId,
        workspaceId,
        ...(branchId ? { branchId } : {}),
      },
      select: { id: true },
    })
    if (!department) {
      throw new MemberRequestError(400, "Bo'lim topilmadi yoki filialga mos emas")
    }
  }
}

/**
 * Taklif qilingan, lekin hisobini hali faollashtirmagan foydalanuvchi:
 * onboarding tokeni bor, hech biri ishlatilmagan va parolni tiklash orqali ham kirmagan.
 */
function isPendingInvitedUser(user: {
  onboardingTokens: Array<{ usedAt: Date | null }>
  passwordResetTokens: Array<{ id: string }>
}): boolean {
  return (
    user.onboardingTokens.length > 0 &&
    user.onboardingTokens.every((token) => token.usedAt === null) &&
    user.passwordResetTokens.length === 0
  )
}

type IssuedOnboardingToken = { id: string; createdAt: Date; token: string }

/**
 * Yangi onboarding token yaratadi. Eski havolalar bu yerda o'chirilmaydi: email yetib bormasa ular
 * ishlashda davom etishi kerak (qarang: revokeOlderOnboardingTokens).
 */
async function issueOnboardingToken(db: TransactionClient, userId: string): Promise<IssuedOnboardingToken> {
  const { token, tokenHash, expiresAt } = createResetToken(INVITE_TOKEN_TTL_MINUTES)
  const { id, createdAt } = await db.onboardingToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
    select: { id: true, createdAt: true },
  })
  return { id, createdAt, token }
}

/** Yangi havola emailga yuborilgach, undan oldingi ishlatilmagan havolalarni bekor qiladi. */
async function revokeOlderOnboardingTokens(db: TransactionClient, userId: string, issued: IssuedOnboardingToken) {
  await db.onboardingToken.deleteMany({
    where: { userId, usedAt: null, id: { not: issued.id }, createdAt: { lte: issued.createdAt } },
  })
}

/**
 * Emailni Resend orqali, u sozlanmagan bo'lsa ish maydonining SMTP emaili orqali yuboradi.
 * Yuborilmasa INVITE_EMAIL_FAILED xatosini tashlaydi.
 * Setup havolasi HECH QACHON API javobida qaytarilmaydi — faqat email orqali.
 * Faqat lokal development'da (email provayderi sozlanmagan bo'lsa) havola server logiga yoziladi.
 */
async function deliverEmail(workspaceId: string, input: SendEmailInput, devOnlyLink?: string): Promise<void> {
  let reason: string
  let message: string

  if (hasResendConfig()) {
    const result = await sendEmail(input)
    if (result.success) return
    reason = result.error
    message = INVITE_EMAIL_FAILED_MESSAGES.notSent
  } else {
    const result = await sendWorkspaceEmail({ workspaceId, ...input })
    if (result.success) return
    if (!result.accountId && process.env.NODE_ENV === "development") {
      logger.warn(
        { to: input.to, link: devOnlyLink },
        "[DEV] Email provider not configured; email not sent (link logged for local testing only)"
      )
      return
    }
    reason = result.error
    message = result.accountId ? INVITE_EMAIL_FAILED_MESSAGES.notSent : INVITE_EMAIL_FAILED_MESSAGES.notConfigured
  }

  logger.warn({ to: input.to, reason }, "Failed to send workspace invite email")
  throw new MemberRequestError(502, message, "INVITE_EMAIL_FAILED")
}

async function sendSetupInviteEmail(workspace: { id: string; name: string }, email: string, setupLink: string) {
  const safeWorkspaceName = escapeHtml(workspace.name)
  return deliverEmail(
    workspace.id,
    {
      to: email,
      subject: `Sizni ${workspace.name} jamoasiga taklif qilishdi`,
      html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #111827;">Salom!</h2>
            <p style="color: #4b5563; line-height: 1.5;">
              Sizni <strong>${safeWorkspaceName}</strong> CRM tizimiga taklif qilishdi.
              Hisobingizni faollashtirish va parol o'rnatish uchun quyidagi tugmani bosing:
            </p>
            <div style="margin: 30px 0; text-align: center;">
              <a href="${setupLink}" style="background-color: #4f46e5; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                Hisobni faollashtirish
              </a>
            </div>
            <p style="color: #9ca3af; font-size: 14px;">
              Agar tugma ishlamasa, ushbu havolani brauzeringizga nusxalab qo'ying:<br>
              <span style="word-break: break-all; color: #6366f1;">${setupLink}</span>
            </p>
            <p style="color: #9ca3af; font-size: 13px;">Havola 24 soat davomida amal qiladi. Agar bu taklifni kutmagan bo'lsangiz, xatni e'tiborsiz qoldiring.</p>
          </div>
        `,
    },
    setupLink
  )
}

async function sendAddedToWorkspaceEmail(workspace: { id: string; name: string }, email: string, loginLink: string) {
  const safeWorkspaceName = escapeHtml(workspace.name)
  return deliverEmail(workspace.id, {
    to: email,
    subject: `Siz ${workspace.name} jamoasiga qo'shildingiz`,
    html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="color: #111827;">Salom!</h2>
          <p style="color: #4b5563; line-height: 1.5;">
            Siz <strong>${safeWorkspaceName}</strong> ish maydoniga a'zo sifatida qo'shildingiz.
            Mavjud hisobingiz bilan tizimga kirib, yuqori o'ng burchakdagi hisob menyusidan shu ish maydonini tanlang.
          </p>
          <div style="margin: 30px 0; text-align: center;">
            <a href="${loginLink}" style="background-color: #4f46e5; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
              Tizimga kirish
            </a>
          </div>
          <p style="color: #9ca3af; font-size: 13px;">Agar bu sizga tegishli bo'lmasa, ish maydoni administratoriga murojaat qiling.</p>
        </div>
      `,
  })
}

/** Email yuborilmasa — yarim holat qoldirmaslik uchun shu so'rovda yaratilgan yozuvlar bekor qilinadi. */
async function rollbackInvite(input: {
  /** null — a'zolik oldindan bor (qayta yuborish), unga tegilmaydi */
  memberId: string | null
  userId: string
  createdUser: boolean
  onboardingTokenId: string | null
  createdRoleId: string | null
}) {
  try {
    if (input.onboardingTokenId) {
      await prisma.onboardingToken.deleteMany({ where: { id: input.onboardingTokenId } })
    }
    if (input.memberId) {
      await prisma.workspaceMember.deleteMany({ where: { id: input.memberId } })
    }
    if (input.createdUser) {
      await prisma.user.deleteMany({
        where: { id: input.userId, memberships: { none: {} } },
      })
    }
    if (input.createdRoleId) {
      await prisma.customRole.deleteMany({ where: { id: input.createdRoleId, members: { none: {} } } })
    }
  } catch (error) {
    // Rollback muvaffaqiyatsiz bo'lsa ham qayta urinish ishlaydi: faollashtirilmagan a'zoga yangi havola yuboriladi.
    logger.error({ err: error, ...input }, "Failed to roll back workspace invite after email failure")
  }
}

/**
 * Faqat shu workspace'ga bog'langan sessiyalarni bekor qiladi (foydalanuvchining boshqa
 * workspace'lardagi sessiyalari saqlanadi). Redis keshidagi sessiyalar ham DB "shadow" yozuvi
 * orqali topilib, deleteSession bilan o'chiriladi.
 */
async function invalidateWorkspaceSessionsForUser(userId: string, workspaceId: string) {
  const sessions = await prisma.session.findMany({
    where: { userId, workspaceId },
    select: { id: true },
  })
  await Promise.allSettled(sessions.map((session: { id: string }) => deleteSession(session.id)))
}

/** Xodimning shu ish maydonidagi ochiq sessiyalari yangi rol va bo'limni darhol oladi (keshdagi a'zolik eskirib qolmaydi). */
async function refreshWorkspaceSessionsForUser(userId: string, workspaceId: string) {
  try {
    const sessions = await prisma.session.findMany({
      where: { userId, workspaceId },
      select: { id: true },
    })
    await Promise.all(sessions.map((session: { id: string }) => switchWorkspace(session.id, workspaceId, userId)))
  } catch (err) {
    // A'zolik bazada saqlangan: sessiya keyingi sinxronlashda o'zi yangilanadi
    logger.warn({ err, userId, workspaceId }, "Failed to refresh member sessions")
  }
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const url = new URL(req.url)
    const parsedQuery = memberQuerySchema.safeParse(Object.fromEntries(url.searchParams))

    if (!parsedQuery.success) {
      return NextResponse.json({ error: "Invalid query", issues: parsedQuery.error.flatten() }, { status: 400 })
    }

    const roleNames = parsedQuery.data.roleNames
      ? parsedQuery.data.roleNames
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean)
      : []
    const orgUnitId = parsedQuery.data.orgUnitId || null
    const isPickerLookup = parsedQuery.data.purpose !== undefined
    const canViewMembers = await hasResourceActionForAuth(auth, "members", "view")

    if (!canViewMembers && roleNames.length === 0 && !orgUnitId && !isPickerLookup) {
      return NextResponse.json({ error: "Missing permission: members:view" }, { status: 403 })
    }

    const where = {
      workspaceId: auth.workspace.id,
      ...(orgUnitId ? { orgUnitId } : {}),
      ...(roleNames.length > 0
        ? {
            OR: roleNames.map((roleName) => ({
              customRole: {
                is: {
                  name: {
                    equals: roleName,
                    mode: "insensitive" as const,
                  },
                },
              },
            })),
          }
        : {}),
      ...(parsedQuery.data.purpose === "deal_owner" || parsedQuery.data.purpose === "lead_owner"
        ? {
            AND: [
              await buildEligibleOwnerWhere(
                auth.workspace.id,
                parsedQuery.data.purpose === "lead_owner" ? "leads" : "deals"
              ),
            ],
          }
        : {}),
    }

    // Mention/owner picker'lar uchun minimal ma'lumot: email va rol qaytarilmaydi.
    if (isPickerLookup || !canViewMembers) {
      const members = await prisma.workspaceMember.findMany({
        where,
        select: {
          id: true,
          userId: true,
          user: {
            select: {
              id: true,
              name: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { user: { name: "asc" } },
      })

      return NextResponse.json({
        members: members.map((member: { id: string; userId: string; user: { id: string; name: string | null; avatarUrl: string | null } }) => ({
          id: member.id,
          userId: member.userId,
          user: {
            id: member.user.id,
            name: member.user.name,
            avatarUrl: member.user.avatarUrl,
          },
        })),
      })
    }

    const members = (await prisma.workspaceMember.findMany({
      where,
      include: memberInclude,
      orderBy: { user: { name: "asc" } },
    })) as WorkspaceMemberListRow[]

    return NextResponse.json({
      members: members.map((member: WorkspaceMemberListRow) => sanitizeCustomRoleForResponse(member)),
    })
  } catch (error) {
    return handleApiError(error, "Fetching workspace members")
  }
}, { requireCsrf: false })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasResourceActionForAuth(auth, "members", "create"))) {
      return NextResponse.json({ error: "Missing permission: members:create" }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    const parsed = addMemberSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0].message, issues: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { email, role, branchId, departmentId, orgUnitId } = parsed.data
    const workspaceId = auth.workspace.id

    if (!isAllowedEmailDomain(email)) {
      return NextResponse.json({ error: EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE }, { status: 400 })
    }

    const actor = await resolveActorMembership(auth)
    if (!actor) {
      return NextResponse.json({ error: "Siz bu ish maydoni a'zosi emassiz" }, { status: 403 })
    }

    // 1) Avval hamma narsa validatsiya qilinadi — hech qanday yozuvsiz.
    const rolePlan = await planRoleAssignment(workspaceId, role)
    await assertRoleAssignmentAllowed(auth, {
      actorIsWorkspaceAdmin: actor.role === Role.admin,
      isSelf: false,
      currentRoleIsAdmin: false,
      plan: rolePlan,
    })
    await assertBranchAndDepartment(workspaceId, branchId, departmentId)
    const assignment = await resolveMembershipAssignment(workspaceId, {
      branchId,
      departmentId,
      orgUnitId,
    })

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        onboardingTokens: { select: { usedAt: true } },
        passwordResetTokens: { where: { usedAt: { not: null } }, select: { id: true }, take: 1 },
        memberships: { select: { workspaceId: true } },
      },
    })
    // Ish maydoni SMTP'si orqali ketgan havolani uning egasi ko'ra oladi, shuning uchun boshqa ish
    // maydoniga ham taklif qilingan hisobning parol o'rnatish havolasi faqat Resend orqali yuboriladi.
    const pendingUser =
      existingUser !== null &&
      isPendingInvitedUser(existingUser) &&
      (hasResendConfig() ||
        existingUser.memberships.every((membership: { workspaceId: string }) => membership.workspaceId === workspaceId))
    const appUrl = resolveAppUrl(req)

    if (existingUser) {
      const existingMembership = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: existingUser.id } },
        include: memberInclude,
      })

      if (existingMembership) {
        if (!pendingUser) {
          return NextResponse.json({ error: "Bu foydalanuvchi allaqachon ish maydoni a'zosi" }, { status: 400 })
        }

        // Taklifda tanlangan rol amaldagi a'zolikka yoziladi, shuning uchun uning hozirgi roli ham tekshiriladi.
        await assertRoleAssignmentAllowed(auth, {
          actorIsWorkspaceAdmin: actor.role === Role.admin,
          isSelf: false,
          currentRoleIsAdmin: existingMembership.role === Role.admin,
          plan: rolePlan,
        })

        // Hisobini hali faollashtirmagan a'zo (masalan oldingi email yetib bormagan) — yangi havola yuboriladi.
        const issued = await prisma.$transaction((tx: TransactionClient) => issueOnboardingToken(tx, existingUser.id))
        try {
          await sendSetupInviteEmail(auth.workspace, email, `${appUrl}/setup-password?token=${issued.token}`)
        } catch (error) {
          await rollbackInvite({
            memberId: null,
            userId: existingUser.id,
            createdUser: false,
            onboardingTokenId: issued.id,
            createdRoleId: null,
          })
          throw error
        }

        const hasAssignmentInput = orgUnitId !== undefined || branchId !== undefined || departmentId !== undefined
        const member = await prisma.$transaction(async (tx: TransactionClient) => {
          await revokeOlderOnboardingTokens(tx, existingUser.id, issued)
          const resolvedRole = await applyRolePlan(workspaceId, rolePlan, tx)
          return tx.workspaceMember.update({
            where: { id: existingMembership.id },
            data: {
              role: resolvedRole.role,
              customRoleId: resolvedRole.customRoleId,
              ...(hasAssignmentInput ? assignment : {}),
            },
            include: memberInclude,
          })
        })

        await recordAuditLog({
          workspaceId,
          userId: auth.user.id,
          action: AuditAction.UPDATE,
          entityType: "workspace_member_invite",
          entityId: existingMembership.id,
          oldData: { role: existingMembership.role, customRoleId: existingMembership.customRoleId },
          newData: { role: member.role, customRoleId: member.customRoleId },
          payload: { invitedUserId: existingUser.id, resent: true },
          req,
        })

        return NextResponse.json({
          member: sanitizeCustomRoleForResponse(member),
          invitation: { emailSent: true, resent: true },
        })
      }
    }

    const placeholderHash = existingUser ? null : await hashPassword(crypto.randomBytes(32).toString("hex"))

    // 2) Yozuvlar bitta tranzaksiyada.
    const created = await prisma.$transaction(async (tx: TransactionClient) => {
      let userId = existingUser?.id ?? null
      let createdUser = false

      if (!userId) {
        const user = await tx.user.create({
          data: {
            email,
            name: email.split("@")[0], // Placeholder name
            passwordHash: placeholderHash as string,
          },
          select: { id: true },
        })
        userId = user.id
        createdUser = true
      }

      const resolvedRole = await applyRolePlan(workspaceId, rolePlan, tx)

      const member = await tx.workspaceMember.create({
        data: {
          workspaceId,
          userId,
          role: resolvedRole.role,
          customRoleId: resolvedRole.customRoleId,
          branchId: assignment.branchId,
          departmentId: assignment.departmentId,
          orgUnitId: assignment.orgUnitId,
        },
        include: memberInclude,
      })

      const issued = createdUser || pendingUser ? await issueOnboardingToken(tx, userId) : null
      const createdRoleId = rolePlan.kind === "create" ? resolvedRole.customRoleId : null

      return { member, userId, createdUser, issued, createdRoleId }
    })

    // 3) Email: yangi/faollashtirilmagan foydalanuvchiga setup havolasi, mavjud foydalanuvchiga xabarnoma.
    try {
      if (created.issued) {
        await sendSetupInviteEmail(auth.workspace, email, `${appUrl}/setup-password?token=${created.issued.token}`)
      } else {
        await sendAddedToWorkspaceEmail(auth.workspace, email, `${appUrl}/login`)
      }
    } catch (error) {
      await rollbackInvite({
        memberId: created.member.id,
        userId: created.userId,
        createdUser: created.createdUser,
        onboardingTokenId: created.issued?.id ?? null,
        createdRoleId: created.createdRoleId,
      })
      throw error
    }

    if (created.issued && !created.createdUser) {
      const { userId, issued } = created
      await prisma.$transaction((tx: TransactionClient) => revokeOlderOnboardingTokens(tx, userId, issued))
    }

    // Bosh sahifadagi xodimlar ro'yxatida darhol ko'rinsin
    await bumpDashboardCacheVersion(workspaceId)

    await recordAuditLog({
      workspaceId,
      userId: auth.user.id,
      action: AuditAction.CREATE,
      entityType: "workspace_member",
      entityId: created.member.id,
      payload: {
        invitedUserId: created.userId,
        newUser: created.createdUser,
        role: created.member.role,
        customRoleId: created.member.customRoleId,
      },
      req,
    })

    return NextResponse.json({
      member: sanitizeCustomRoleForResponse(created.member),
      // Foydalanuvchi tizimda oldindan bormi-yo'qligi (account enumeration) javobda oshkor qilinmaydi.
      invitation: { emailSent: true, resent: false },
    })
  } catch (err) {
    return memberErrorResponse(err, "Inviting workspace member")
  }
}, { rateLimit: { limit: 30, windowSeconds: 60 } })

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasResourceActionForAuth(auth, "members", "edit"))) {
      return NextResponse.json({ error: "Missing permission: members:edit" }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    const parsed = updateMemberSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0].message, issues: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { memberId, role, branchId, departmentId, orgUnitId } = parsed.data
    const workspaceId = auth.workspace.id

    const actor = await resolveActorMembership(auth)
    if (!actor) {
      return NextResponse.json({ error: "Siz bu ish maydoni a'zosi emassiz" }, { status: 403 })
    }

    const existingMember = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      select: {
        id: true,
        userId: true,
        role: true,
        customRoleId: true,
        branchId: true,
        departmentId: true,
        orgUnitId: true,
      },
    })
    if (!existingMember) {
      return NextResponse.json({ error: "Xodim topilmadi" }, { status: 404 })
    }

    const hasAssignmentOverride =
      orgUnitId !== undefined || branchId !== undefined || departmentId !== undefined
    // Bo'lim voronkalarga kirish doirasini belgilaydi: "Bo'limsiz" xodim barcha voronkalarni ko'radi.
    if (hasAssignmentOverride && existingMember.userId === auth.user.id && actor.role !== Role.admin) {
      throw new MemberRequestError(
        403,
        "O'zingizning bo'limingizni o'zgartira olmaysiz. Buni ish maydoni administratori qiladi.",
        "ROLE_ASSIGNMENT_FORBIDDEN"
      )
    }

    let rolePlan: RoleAssignmentPlan | null = null
    if (role !== undefined) {
      const plan = await planRoleAssignment(workspaceId, role)
      const isNoopRoleChange =
        (plan.kind === "admin" && existingMember.role === Role.admin) ||
        (plan.kind === "existing" &&
          existingMember.role !== Role.admin &&
          plan.customRoleId === existingMember.customRoleId)

      if (!isNoopRoleChange) {
        await assertRoleAssignmentAllowed(auth, {
          actorIsWorkspaceAdmin: actor.role === Role.admin,
          isSelf: existingMember.userId === auth.user.id,
          currentRoleIsAdmin: existingMember.role === Role.admin,
          plan,
        })
        rolePlan = plan
      }
    }

    const nextBranchId = branchId !== undefined ? branchId : existingMember.branchId
    const nextDepartmentId =
      departmentId !== undefined
        ? departmentId
        : branchId === null
          ? null
          : existingMember.departmentId

    // Faqat yuborilgan qiymatlar tekshiriladi: bazadagi eski juftlik rol o'zgartirishga to'sqinlik qilmasin
    if (branchId !== undefined || departmentId !== undefined) {
      await assertBranchAndDepartment(workspaceId, nextBranchId, nextDepartmentId)
    }

    const assignment = hasAssignmentOverride
      ? await resolveMembershipAssignment(workspaceId, {
          branchId: nextBranchId ?? null,
          departmentId: nextDepartmentId ?? null,
          orgUnitId,
        })
      : null

    const member = await prisma.$transaction(async (tx: TransactionClient) => {
      const updateData: {
        role?: WorkspaceRole
        customRoleId?: string | null
        branchId?: string | null
        departmentId?: string | null
        orgUnitId?: string | null
      } = {}

      if (assignment) {
        updateData.branchId = assignment.branchId
        updateData.departmentId = assignment.departmentId
        updateData.orgUnitId = assignment.orgUnitId
      }

      if (rolePlan) {
        const resolvedRole = await applyRolePlan(workspaceId, rolePlan, tx)
        updateData.role = resolvedRole.role
        updateData.customRoleId = resolvedRole.customRoleId

        if (existingMember.role === Role.admin && resolvedRole.role !== Role.admin) {
          const adminCount = await tx.workspaceMember.count({
            where: { workspaceId, role: Role.admin },
          })
          if (adminCount <= 1) {
            throw new MemberRequestError(400, "Oxirgi administratorning rolini o'zgartirib bo'lmaydi")
          }
        }
      }

      if (Object.keys(updateData).length === 0) {
        return tx.workspaceMember.findFirstOrThrow({
          where: { id: memberId, workspaceId },
          include: memberInclude,
        })
      }

      return tx.workspaceMember.update({
        where: { id: existingMember.id },
        data: updateData,
        include: memberInclude,
      })
    })

    // Filiali ko'rsatilmagan bitimlar mas'ul xodimning filialiga hisoblanadi
    if (member.branchId !== existingMember.branchId) await bumpDashboardCacheVersion(workspaceId)

    if (rolePlan || assignment) {
      await refreshWorkspaceSessionsForUser(existingMember.userId, workspaceId)
    }

    if (rolePlan) {
      await recordAuditLog({
        workspaceId,
        userId: auth.user.id,
        action: AuditAction.UPDATE,
        entityType: "workspace_member_role",
        entityId: existingMember.id,
        oldData: { role: existingMember.role, customRoleId: existingMember.customRoleId },
        newData: { role: member.role, customRoleId: member.customRoleId },
        payload: { targetUserId: existingMember.userId },
        req,
      })
    }

    return NextResponse.json({ member: sanitizeCustomRoleForResponse(member) })
  } catch (err) {
    return memberErrorResponse(err, "Updating workspace member")
  }
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasResourceActionForAuth(auth, "members", "delete"))) {
      return NextResponse.json({ error: "Missing permission: members:delete" }, { status: 403 })
    }

    const { searchParams } = new URL(req.url)
    const memberId = searchParams.get("id")

    if (!memberId) {
      return NextResponse.json({ error: "Xodim tanlanmagan" }, { status: 400 })
    }

    const workspaceId = auth.workspace.id
    const actor = await resolveActorMembership(auth)
    if (!actor) {
      return NextResponse.json({ error: "Siz bu ish maydoni a'zosi emassiz" }, { status: 403 })
    }

    const member = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      select: { id: true, role: true, userId: true, customRoleId: true },
    })
    if (!member) {
      return NextResponse.json({ error: "Xodim topilmadi" }, { status: 404 })
    }

    const decision = evaluateMemberRemoval({
      actorIsWorkspaceAdmin: actor.role === Role.admin,
      isSelf: member.userId === auth.user.id,
      targetIsAdmin: member.role === Role.admin,
    })
    if (!decision.allowed) {
      return NextResponse.json({ error: decision.reason, code: "ROLE_ASSIGNMENT_FORBIDDEN" }, { status: decision.status })
    }

    // Check if it's the last admin
    if (member.role === Role.admin) {
      const adminCount = await prisma.workspaceMember.count({
        where: { workspaceId, role: Role.admin },
      })
      if (adminCount <= 1) {
        return NextResponse.json({ error: "Oxirgi administratorni olib tashlab bo'lmaydi" }, { status: 400 })
      }
    }

    await prisma.$transaction(async (tx: TransactionClient) => {
      await tx.workspaceMember.delete({ where: { id: member.id } })
      await tx.orgUnit.updateMany({
        where: { workspaceId, managerUserId: member.userId },
        data: { managerUserId: null },
      })
      // Bekor qilingan taklif havolasi ishlamasin. Token o'chirilmaydi: qayta taklif "hisob hali ochilmagan"ini shundan biladi.
      await tx.onboardingToken.updateMany({
        where: { userId: member.userId, usedAt: null, user: { memberships: { none: {} } } },
        data: { expiresAt: new Date() },
      })
      // Uning extension'iga kelgan qo'ng'iroqlar endi tizimga kira olmaydigan xodimga tushmasin.
      await tx.utelExtensionMapping.updateMany({
        where: { workspaceId, userId: member.userId },
        data: { userId: null, softphoneEnabled: false },
      })
      await tx.utelAccount.updateMany({
        where: { workspaceId, defaultOwnerUserId: member.userId },
        data: { defaultOwnerUserId: null },
      })
    })

    await bumpDashboardCacheVersion(workspaceId)

    // Faqat shu workspace sessiyalari bekor qilinadi; boshqa workspace'lardagi sessiyalar saqlanadi.
    await invalidateWorkspaceSessionsForUser(member.userId, workspaceId).catch((err: unknown) => {
      logger.warn({ err, userId: member.userId, workspaceId }, "Failed to invalidate removed member sessions")
    })

    await recordAuditLog({
      workspaceId,
      userId: auth.user.id,
      action: AuditAction.DELETE,
      entityType: "workspace_member",
      entityId: member.id,
      payload: { removedUserId: member.userId, role: member.role, customRoleId: member.customRoleId },
      req,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    return memberErrorResponse(err, "Removing workspace member")
  }
})
