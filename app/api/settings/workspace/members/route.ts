import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { resolveAppUrl } from "@/lib/server/app-url"
import { hashPassword, createResetToken, invalidateAllUserSessions } from "@/lib/server/auth"
import { ensureCustomRole, ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { sendEmail } from "@/lib/server/email"
import { isAllowedEmailDomain } from "@/lib/email-validation"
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

const LEGACY_RESERVED_ROLE_NAMES = new Set(["agent", "manager", "member", "custom"])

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
  const normalizedRoleName = member.customRole?.name?.trim().toLowerCase() || ""
  if (!LEGACY_RESERVED_ROLE_NAMES.has(normalizedRoleName)) {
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

async function resolveRoleAssignment(
  workspaceId: string,
  roleInput: z.infer<typeof roleInputSchema>,
  tx: TransactionClient
): Promise<{ role: WorkspaceRole; customRoleId: string | null }> {
  const isAdminRoleName = (name?: string | null) =>
    (name ?? "").trim().toLowerCase() === "admin"
  const isLegacyReservedRoleName = (name?: string | null) =>
    LEGACY_RESERVED_ROLE_NAMES.has((name ?? "").trim().toLowerCase())

  if (typeof roleInput === "string") {
    if (roleInput === Role.admin) {
      const adminRole = await ensureWorkspaceAdminRole(workspaceId, tx)
      return { role: Role.admin, customRoleId: adminRole.id }
    }

    throw new Error("Custom role tanlanmagan")
  }

  if (roleInput.type === "admin") {
    const adminRole = await ensureWorkspaceAdminRole(workspaceId, tx)
    return { role: Role.admin, customRoleId: adminRole.id }
  }

  if (roleInput.customRoleId) {
    const existingRole = await tx.customRole.findFirst({
      where: { id: roleInput.customRoleId, workspaceId },
      select: { id: true, name: true },
    })
    if (!existingRole) {
      throw new Error("Role not found in this workspace")
    }
    if (isAdminRoleName(existingRole.name)) {
      const adminRole = await ensureWorkspaceAdminRole(workspaceId, tx)
      return { role: Role.admin, customRoleId: adminRole.id }
    }
    if (isLegacyReservedRoleName(existingRole.name)) {
      throw new Error("Role not supported")
    }
    return { role: Role.custom, customRoleId: existingRole.id }
  }

  if (roleInput.customRoleName) {
    if (isAdminRoleName(roleInput.customRoleName)) {
      const adminRole = await ensureWorkspaceAdminRole(workspaceId, tx)
      return { role: Role.admin, customRoleId: adminRole.id }
    }
    if (isLegacyReservedRoleName(roleInput.customRoleName)) {
      throw new Error("Role name is reserved")
    }

    const createdRole = await ensureCustomRole(
      workspaceId,
      {
        name: roleInput.customRoleName,
        template: "view",
      },
      tx
    )
    return { role: Role.custom, customRoleId: createdRole.id }
  }

  throw new Error("Custom role tanlanmagan")
}

async function resolveMembershipAssignment(
  workspaceId: string,
  input: MembershipAssignmentInput
): Promise<ResolvedMembershipAssignment> {
  if (input.orgUnitId !== undefined) {
    if (input.orgUnitId) {
      const orgUnit = await orgStructureService.getById(workspaceId, input.orgUnitId)
      if (!orgUnit) {
        throw new Error("Org unit topilmadi")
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

    const members = (await prisma.workspaceMember.findMany({
      where: {
        workspaceId: auth.workspace.id,
        ...(orgUnitId ? { orgUnitId } : {}),
        ...(roleNames.length > 0
          ? {
              OR: roleNames.map((roleName) => ({
                customRole: {
                  is: {
                    name: {
                      equals: roleName,
                      mode: "insensitive",
                    },
                  },
                },
              })),
            }
          : {}),
      },
      include: {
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
      },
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

    if (!isAllowedEmailDomain(email)) {
      return NextResponse.json({ error: "Faqat gmail.com va mail.ru emaillari qabul qilinadi." }, { status: 400 })
    }


    let user = await prisma.user.findUnique({ where: { email } })
    let setupLink = null

    if (!user) {
      // Create user with a dummy password hash
      const placeholderHash = await hashPassword(crypto.randomBytes(16).toString('hex'))
      user = await prisma.user.create({
        data: {
          email,
          name: email.split('@')[0], // Placeholder name
          passwordHash: placeholderHash,
        }
      })

      // Create onboarding token
      const { token, tokenHash, expiresAt } = createResetToken(24 * 60) // 24 hours
      await prisma.onboardingToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        }
      })

      const appUrl = resolveAppUrl(req)
      setupLink = `${appUrl}/setup-password?token=${token}`
      const safeWorkspaceName = escapeHtml(auth.workspace.name)

      // Send email
      try {
        await sendEmail({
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
              </div>
            `
        })
      } catch (mailError) {
        logger.warn({ email, err: mailError }, "Failed to send invite email")
      }
    }

    const existing = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: auth.workspace.id, userId: user.id } },
    })

    if (existing) {
      return NextResponse.json({ error: "User is already a member" }, { status: 400 })
    }

    if (branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: branchId, workspaceId: auth.workspace.id },
        select: { id: true },
      })
      if (!branch) {
        return NextResponse.json({ error: "Filial topilmadi" }, { status: 400 })
      }
    }
    if (departmentId) {
      const department = await prisma.department.findFirst({
        where: {
          id: departmentId,
          workspaceId: auth.workspace.id,
          ...(branchId ? { branchId } : {}),
        },
        select: { id: true },
      })
      if (!department) {
        return NextResponse.json({ error: "Bo'lim topilmadi yoki filialga mos emas" }, { status: 400 })
      }
    }

    const assignment = await resolveMembershipAssignment(auth.workspace.id, {
      branchId,
      departmentId,
      orgUnitId,
    })

    const member = await prisma.$transaction(async (tx: TransactionClient) => {
      const resolvedRole = await resolveRoleAssignment(auth.workspace!.id, role, tx)

      return tx.workspaceMember.create({
        data: {
          workspaceId: auth.workspace!.id,
          userId: user.id,
          role: resolvedRole.role,
          customRoleId: resolvedRole.customRoleId,
          branchId: assignment.branchId,
          departmentId: assignment.departmentId,
          orgUnitId: assignment.orgUnitId,
        },
        include: {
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
        },
      })
    })

    return NextResponse.json({ member: sanitizeCustomRoleForResponse(member), setupLink })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
})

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

    const existingMember = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId: auth.workspace.id },
      select: { id: true, role: true, branchId: true, departmentId: true, orgUnitId: true },
    })
    if (!existingMember) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 })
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

    if (nextBranchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: nextBranchId, workspaceId: auth.workspace.id },
        select: { id: true },
      })
      if (!branch) {
        return NextResponse.json({ error: "Filial topilmadi" }, { status: 400 })
      }
    }

    if (nextDepartmentId) {
      const department = await prisma.department.findFirst({
        where: {
          id: nextDepartmentId,
          workspaceId: auth.workspace.id,
          ...(nextBranchId ? { branchId: nextBranchId } : {}),
        },
        select: { id: true },
      })
      if (!department) {
        return NextResponse.json({ error: "Bo'lim topilmadi yoki filialga mos emas" }, { status: 400 })
      }
    }

    const assignment = hasAssignmentOverride
      ? await resolveMembershipAssignment(auth.workspace.id, {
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

      if (role !== undefined) {
        const resolvedRole = await resolveRoleAssignment(auth.workspace!.id, role, tx)
        updateData.role = resolvedRole.role
        updateData.customRoleId = resolvedRole.customRoleId

        if (existingMember.role === Role.admin && resolvedRole.role !== Role.admin) {
          const adminCount = await tx.workspaceMember.count({
            where: { workspaceId: auth.workspace!.id, role: Role.admin },
          })
          if (adminCount <= 1) {
            throw new Error("Cannot change the last admin")
          }
        }
      }

      if (Object.keys(updateData).length === 0) {
        return tx.workspaceMember.findFirstOrThrow({
          where: { id: memberId, workspaceId: auth.workspace!.id },
          include: {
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
          },
        })
      }

      return tx.workspaceMember.update({
        where: { id: memberId },
        data: updateData,
        include: {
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
        },
      })
    })


    return NextResponse.json({ member: sanitizeCustomRoleForResponse(member) })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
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

    // Check if it's the last admin
    const member = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId: auth.workspace!.id },
      select: { id: true, role: true, userId: true },
    })
    if (!member) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 })
    }
    if (member?.role === Role.admin) {
      const adminCount = await prisma.workspaceMember.count({
        where: { workspaceId: auth.workspace!.id, role: Role.admin },
      })
      if (adminCount <= 1) {
        return NextResponse.json({ error: "Cannot remove the last admin" }, { status: 400 })
      }
    }

    await prisma.workspaceMember.delete({
      where: { id: member.id },
    })
    await invalidateAllUserSessions(member.userId).catch((err: unknown) => {
      logger.warn({ err, userId: member.userId }, "Failed to invalidate removed member sessions")
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
})
