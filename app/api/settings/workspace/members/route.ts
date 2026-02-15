import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAppUrlBase } from "@/lib/server/app-url"
import { getAuth, hashPassword, createResetToken, invalidateAllUserSessions } from "@/lib/server/auth"
import { ensureCustomRole, ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { Prisma, Role } from "@prisma/client"
import { sendEmail } from "@/lib/server/email"
import { isAllowedEmailDomain } from "@/lib/email-validation"
import { logger } from "@/lib/server/logger"
import { handleApiError } from "@/lib/server/responses"
import { validateCsrfToken } from "@/lib/server/csrf"
import crypto from "crypto"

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
  z.nativeEnum(Role),
  z.object({
    type: z.enum(["admin", "custom"]),
    customRoleId: z.string().optional().nullable(),
    customRoleName: z.string().trim().min(1).max(50).optional().nullable(),
  }),
])

const addMemberSchema = z.object({
  email: z.string().email("Invalid email format").max(254).transform(e => e.toLowerCase().trim()),
  role: roleInputSchema,
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
})

const updateMemberSchema = z.object({
  memberId: z.string().min(1, "Member ID is required"),
  role: roleInputSchema.optional(),
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
})

async function resolveRoleAssignment(
  workspaceId: string,
  roleInput: z.infer<typeof roleInputSchema>,
  tx: Prisma.TransactionClient
): Promise<{ role: Role; customRoleId: string | null }> {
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
        template: "empty",
      },
      tx
    )
    return { role: Role.custom, customRoleId: createdRole.id }
  }

  throw new Error("Custom role tanlanmagan")
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "members", "view"))) {
    return NextResponse.json({ error: "Missing permission: members:view" }, { status: 403 })
  }

  try {
    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId: auth.workspace.id },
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
        customRole: { select: { id: true, name: true, description: true, isDefault: true } },
      },
      orderBy: { user: { name: "asc" } },
    })

    return NextResponse.json({ members: members.map((member) => sanitizeCustomRoleForResponse(member)) })
  } catch (error) {
    return handleApiError(error, "Fetching workspace members")
  }
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "members", "create"))) {
    return NextResponse.json({ error: "Missing permission: members:create" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = addMemberSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { email, role, branchId, departmentId } = parsed.data
    const workspaceHasBranches = !!auth.workspace.hasBranches
    const effectiveBranchId = workspaceHasBranches ? branchId ?? null : null
    const effectiveDepartmentId = workspaceHasBranches ? departmentId ?? null : null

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

      const appUrl = getAppUrlBase(req.nextUrl.origin)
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

    if (workspaceHasBranches && effectiveBranchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: effectiveBranchId, workspaceId: auth.workspace.id },
        select: { id: true },
      })
      if (!branch) {
        return NextResponse.json({ error: "Filial topilmadi" }, { status: 400 })
      }
    }
    if (workspaceHasBranches && effectiveDepartmentId) {
      const department = await prisma.department.findFirst({
        where: {
          id: effectiveDepartmentId,
          branch: { workspaceId: auth.workspace.id },
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        },
        select: { id: true },
      })
      if (!department) {
        return NextResponse.json({ error: "Bo'lim topilmadi yoki filialga mos emas" }, { status: 400 })
      }
    }

    const member = await prisma.$transaction(async (tx) => {
      const resolvedRole = await resolveRoleAssignment(auth.workspace!.id, role, tx)

      return tx.workspaceMember.create({
        data: {
          workspaceId: auth.workspace!.id,
          userId: user.id,
          role: resolvedRole.role,
          customRoleId: resolvedRole.customRoleId,
          branchId: effectiveBranchId,
          departmentId: effectiveDepartmentId,
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              name: true,
            },
          },
          customRole: { select: { id: true, name: true, description: true, isDefault: true } },
        },
      })
    })

    return NextResponse.json({ member: sanitizeCustomRoleForResponse(member), setupLink })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "members", "edit"))) {
    return NextResponse.json({ error: "Missing permission: members:edit" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = updateMemberSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const { memberId, role, branchId, departmentId } = parsed.data
    const workspaceHasBranches = !!auth.workspace.hasBranches

    const existingMember = await prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId: auth.workspace.id },
      select: { id: true, role: true, branchId: true },
    })
    if (!existingMember) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 })
    }

    let effectiveBranchId: string | null | undefined = undefined
    let effectiveDepartmentId: string | null | undefined = undefined

    if (!workspaceHasBranches) {
      effectiveBranchId = null
      effectiveDepartmentId = null
    } else {
      if (branchId !== undefined) effectiveBranchId = branchId
      if (departmentId !== undefined) effectiveDepartmentId = departmentId
      if (effectiveBranchId === null) {
        effectiveDepartmentId = null
      }
    }

    const resolvedBranchForDepartment =
      effectiveBranchId !== undefined ? effectiveBranchId : existingMember.branchId

    if (workspaceHasBranches && effectiveBranchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: effectiveBranchId, workspaceId: auth.workspace.id },
        select: { id: true },
      })
      if (!branch) {
        return NextResponse.json({ error: "Filial topilmadi" }, { status: 400 })
      }
    }

    if (workspaceHasBranches && effectiveDepartmentId) {
      const department = await prisma.department.findFirst({
        where: {
          id: effectiveDepartmentId,
          branch: { workspaceId: auth.workspace.id },
          ...(resolvedBranchForDepartment ? { branchId: resolvedBranchForDepartment } : {}),
        },
        select: { id: true },
      })
      if (!department) {
        return NextResponse.json({ error: "Bo'lim topilmadi yoki filialga mos emas" }, { status: 400 })
      }
    }

    const member = await prisma.$transaction(async (tx) => {
      const updateData: {
        role?: Role
        customRoleId?: string | null
        branchId?: string | null
        departmentId?: string | null
      } = {}

      if (effectiveBranchId !== undefined) updateData.branchId = effectiveBranchId
      if (effectiveDepartmentId !== undefined) updateData.departmentId = effectiveDepartmentId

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
          customRole: { select: { id: true, name: true, description: true, isDefault: true } },
        },
      })
    })


    return NextResponse.json({ member: sanitizeCustomRoleForResponse(member) })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "members", "delete"))) {
    return NextResponse.json({ error: "Missing permission: members:delete" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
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
    await invalidateAllUserSessions(member.userId).catch((err) => {
      logger.warn({ err, userId: member.userId }, "Failed to invalidate removed member sessions")
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
