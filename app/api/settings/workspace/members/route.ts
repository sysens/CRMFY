import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { resolveAppUrl } from "@/lib/server/app-url"
import { hashPassword, createResetToken, deleteSession } from "@/lib/server/auth"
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
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { hasResendConfig, sendEmail, type SendEmailInput } from "@/lib/server/email"
import { EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE, isAllowedEmailDomain } from "@/lib/email-validation"
import { logger } from "@/lib/server/logger"
import { handleApiError } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"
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
const INVITE_EMAIL_FAILED_MESSAGE =
  "Taklif emailini yuborib bo'lmadi. Email sozlamalarini tekshirib, qayta urinib ko'ring."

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
    customRoleName: z.string().trim().min(1).max(50).optional().nullable(),
  }),
])

const addMemberSchema = z.object({
  email: z.string().email("Invalid email format").max(254).transform(e => e.toLowerCase().trim()),
  role: roleInputSchema,
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  orgUnitId: z.string().optional().nullable(),
})

const updateMemberSchema = z.object({
  memberId: z.string().min(1, "Member ID is required"),
  role: roleInputSchema.optional(),
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  orgUnitId: z.string().optional().nullable(),
})

const memberQuerySchema = z.object({
  purpose: z.enum(["mentions"]).optional(),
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
    throw new MemberRequestError(400, "Custom role tanlanmagan")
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
      throw new MemberRequestError(400, "Role not found in this workspace")
    }
    if (isAdminRoleName(existingRole.name)) {
      return { kind: "admin" }
    }
    if (isLegacyReservedRoleName(existingRole.name)) {
      throw new MemberRequestError(400, "Role not supported")
    }
    return { kind: "existing", customRoleId: existingRole.id }
  }

  if (roleInput.customRoleName) {
    if (isAdminRoleName(roleInput.customRoleName)) {
      return { kind: "admin" }
    }
    if (isLegacyReservedRoleName(roleInput.customRoleName)) {
      throw new MemberRequestError(400, "Role name is reserved")
    }

    const existingRole = await findCustomRoleByName(workspaceId, roleInput.customRoleName)
    if (existingRole) {
      if (isAdminRoleName(existingRole.name)) {
        return { kind: "admin" }
      }
      if (isLegacyReservedRoleName(existingRole.name)) {
        throw new MemberRequestError(400, "Role not supported")
      }
      return { kind: "existing", customRoleId: existingRole.id }
    }

    return { kind: "create", name: roleInput.customRoleName }
  }

  throw new MemberRequestError(400, "Custom role tanlanmagan")
}

async function applyRolePlan(
  workspaceId: string,
  plan: RoleAssignmentPlan,
  tx: TransactionClient
): Promise<{ role: WorkspaceRole; customRoleId: string | null }> {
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
      "Yangi rol yaratish uchun rollarni boshqarish (settings:edit) huquqi kerak",
      "ROLE_ASSIGNMENT_FORBIDDEN"
    )
  }
}

async function resolveMembershipAssignment(
  workspaceId: string,
  input: MembershipAssignmentInput
): Promise<ResolvedMembershipAssignment> {
  if (input.orgUnitId !== undefined) {
    if (input.orgUnitId) {
      const orgUnit = await orgStructureService.getById(workspaceId, input.orgUnitId)
      if (!orgUnit) {
        throw new MemberRequestError(400, "Org unit topilmadi")
      }

      return {
        branchId: orgUnit.compatibility.branchId,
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

  return {
    branchId,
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

/** Eski ishlatilmagan havolalarni bekor qilib, yangi onboarding token yaratadi. */
async function issueOnboardingToken(db: TransactionClient, userId: string): Promise<string> {
  const { token, tokenHash, expiresAt } = createResetToken(INVITE_TOKEN_TTL_MINUTES)
  await db.onboardingToken.deleteMany({ where: { userId, usedAt: null } })
  await db.onboardingToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  })
  return token
}

/**
 * Emailni yuboradi. Setup havolasi HECH QACHON API javobida qaytarilmaydi — faqat email orqali.
 * Faqat lokal development'da (email provayderi sozlanmagan bo'lsa) havola server logiga yoziladi.
 */
async function deliverEmail(input: SendEmailInput, devOnlyLink?: string): Promise<boolean> {
  if (!hasResendConfig() && process.env.NODE_ENV === "development") {
    logger.warn(
      { to: input.to, link: devOnlyLink },
      "[DEV] Email provider not configured; email not sent (link logged for local testing only)"
    )
    return true
  }

  const result = await sendEmail(input)
  if (!result.success) {
    logger.warn({ to: input.to, reason: result.error }, "Failed to send workspace invite email")
    return false
  }
  return true
}

async function sendSetupInviteEmail(email: string, workspaceName: string, setupLink: string) {
  const safeWorkspaceName = escapeHtml(workspaceName)
  return deliverEmail(
    {
      to: email,
      subject: `Sizni ${safeWorkspaceName} jamoasiga taklif qilishdi`,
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

async function sendAddedToWorkspaceEmail(email: string, workspaceName: string, loginLink: string) {
  const safeWorkspaceName = escapeHtml(workspaceName)
  return deliverEmail({
    to: email,
    subject: `Siz ${safeWorkspaceName} jamoasiga qo'shildingiz`,
    html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="color: #111827;">Salom!</h2>
          <p style="color: #4b5563; line-height: 1.5;">
            Siz <strong>${safeWorkspaceName}</strong> ish maydoniga a'zo sifatida qo'shildingiz.
            Mavjud hisobingiz bilan tizimga kirib, ish maydonini tanlashingiz mumkin.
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

/** Email yuborilmasa — yarim holat qoldirmaslik uchun yaratilgan a'zolik (va yangi user) bekor qilinadi. */
async function rollbackInvite(input: { memberId: string; userId: string; createdUser: boolean }) {
  try {
    await prisma.workspaceMember.deleteMany({ where: { id: input.memberId } })
    if (input.createdUser) {
      await prisma.user.deleteMany({
        where: { id: input.userId, memberships: { none: {} } },
      })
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
    const isMentionLookup = parsedQuery.data.purpose === "mentions"
    const canViewMembers = await hasResourceActionForAuth(auth, "members", "view")

    if (!canViewMembers && roleNames.length === 0 && !orgUnitId && !isMentionLookup) {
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
    }

    // Mention/owner picker'lar uchun minimal ma'lumot: email va rol qaytarilmaydi.
    if (isMentionLookup || !canViewMembers) {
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
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { email, role, branchId, departmentId, orgUnitId } = parsed.data
    const workspaceId = auth.workspace.id

    if (!isAllowedEmailDomain(email)) {
      return NextResponse.json({ error: EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE }, { status: 400 })
    }

    const actor = await resolveActorMembership(auth)
    if (!actor) {
      return NextResponse.json({ error: "Missing workspace membership" }, { status: 403 })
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
      },
    })
    const pendingUser = existingUser ? isPendingInvitedUser(existingUser) : false
    const appUrl = resolveAppUrl(req)

    if (existingUser) {
      const existingMembership = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: existingUser.id } },
        include: memberInclude,
      })

      if (existingMembership) {
        if (!pendingUser) {
          return NextResponse.json({ error: "User is already a member" }, { status: 400 })
        }

        // Hisobini hali faollashtirmagan a'zo (masalan oldingi email yetib bormagan) — yangi havola yuboriladi.
        const token = await prisma.$transaction((tx: TransactionClient) => issueOnboardingToken(tx, existingUser.id))
        const delivered = await sendSetupInviteEmail(
          email,
          auth.workspace.name,
          `${appUrl}/setup-password?token=${token}`
        )
        if (!delivered) {
          throw new MemberRequestError(502, INVITE_EMAIL_FAILED_MESSAGE, "INVITE_EMAIL_FAILED")
        }

        await recordAuditLog({
          workspaceId,
          userId: auth.user.id,
          action: AuditAction.UPDATE,
          entityType: "workspace_member_invite",
          entityId: existingMembership.id,
          payload: { invitedUserId: existingUser.id, resent: true },
          req,
        })

        return NextResponse.json({
          member: sanitizeCustomRoleForResponse(existingMembership),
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

      const token = createdUser || pendingUser ? await issueOnboardingToken(tx, userId) : null

      return { member, userId, createdUser, token }
    })

    // 3) Email: yangi/faollashtirilmagan foydalanuvchiga setup havolasi, mavjud foydalanuvchiga xabarnoma.
    const delivered = created.token
      ? await sendSetupInviteEmail(email, auth.workspace.name, `${appUrl}/setup-password?token=${created.token}`)
      : await sendAddedToWorkspaceEmail(email, auth.workspace.name, `${appUrl}/login`)

    if (!delivered) {
      await rollbackInvite({
        memberId: created.member.id,
        userId: created.userId,
        createdUser: created.createdUser,
      })
      throw new MemberRequestError(502, INVITE_EMAIL_FAILED_MESSAGE, "INVITE_EMAIL_FAILED")
    }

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
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { memberId, role, branchId, departmentId, orgUnitId } = parsed.data
    const workspaceId = auth.workspace.id

    const actor = await resolveActorMembership(auth)
    if (!actor) {
      return NextResponse.json({ error: "Missing workspace membership" }, { status: 403 })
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
      return NextResponse.json({ error: "Member not found" }, { status: 404 })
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

    const hasAssignmentOverride =
      orgUnitId !== undefined || branchId !== undefined || departmentId !== undefined
    const nextBranchId = branchId !== undefined ? branchId : existingMember.branchId
    const nextDepartmentId =
      departmentId !== undefined
        ? departmentId
        : branchId === null
          ? null
          : existingMember.departmentId

    await assertBranchAndDepartment(workspaceId, nextBranchId, nextDepartmentId)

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
            throw new MemberRequestError(400, "Cannot change the last admin")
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
      return NextResponse.json({ error: "Member ID is required" }, { status: 400 })
    }

    const workspaceId = auth.workspace.id
    const actor = await resolveActorMembership(auth)
    if (!actor) {
      return NextResponse.json({ error: "Missing workspace membership" }, { status: 403 })
    }

    const member = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      select: { id: true, role: true, userId: true, customRoleId: true },
    })
    if (!member) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 })
    }

    const decision = evaluateMemberRemoval({
      actorIsWorkspaceAdmin: actor.role === Role.admin,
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
        return NextResponse.json({ error: "Cannot remove the last admin" }, { status: 400 })
      }
    }

    await prisma.workspaceMember.delete({
      where: { id: member.id },
    })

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
