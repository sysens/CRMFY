import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { ensureCustomRole, ensureWorkspaceDefaultRoles, findCustomRoleByName, ROLE_ACTIONS, ROLE_RESOURCES } from "@/lib/server/custom-roles"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

type RolePermissionRow = {
  id: string
  workspaceId: string
  roleId: string
  resource: string
  action: string
  allowed: boolean
}

type CustomRoleListRow = {
  id: string
  workspaceId: string
  name: string
  description: string | null
  isDefault: boolean
  createdAt: Date
  updatedAt: Date
  permissions?: RolePermissionRow[]
}

const roleCreateSchema = z.object({
  name: z.string().min(1).max(50),
  description: z.string().optional().nullable(),
  permissions: z.array(z.object({
    resource: z.string(),
    action: z.string(),
    allowed: z.boolean(),
  })).optional(),
})

const roleUpdateSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  description: z.string().optional().nullable(),
  isDefault: z.boolean().optional(),
})

const permissionUpdateSchema = z.object({
  permissions: z.array(z.object({
    resource: z.string(),
    action: z.string(),
    allowed: z.boolean(),
  })),
})

const LEGACY_RESERVED_ROLE_NAMES = new Set(["agent", "manager", "member", "custom"])
const DEPARTMENT_NAME_AS_ROLE_ERROR =
  "Bu nom bo'lim nomi. Rol uchun Operator, Sotuvchi, Menejer kabi vazifa/ruxsat nomini kiriting."

function normalizeRoleName(name: string) {
  return name.trim().toLowerCase()
}

function isLegacyReservedRoleName(name: string) {
  return LEGACY_RESERVED_ROLE_NAMES.has(normalizeRoleName(name))
}

async function getWorkspaceDepartmentRoleNames(workspaceId: string) {
  const departments = await prisma.orgUnit.findMany({
    where: {
      workspaceId,
      type: "DEPARTMENT",
      isActive: true,
    },
    select: { name: true },
  })

  return new Set(departments.map((department) => normalizeRoleName(department.name)))
}

async function getRoleNameValidationError(workspaceId: string, name: string) {
  if (isLegacyReservedRoleName(name)) {
    return "Role name is reserved"
  }

  const departmentNames = await getWorkspaceDepartmentRoleNames(workspaceId)
  if (departmentNames.has(normalizeRoleName(name))) {
    return DEPARTMENT_NAME_AS_ROLE_ERROR
  }

  return null
}

async function cleanupUnusedDepartmentNamedRoles(workspaceId: string) {
  const departmentNames = await getWorkspaceDepartmentRoleNames(workspaceId)
  if (departmentNames.size === 0) {
    return departmentNames
  }

  const roles = await prisma.customRole.findMany({
    where: { workspaceId },
    select: {
      id: true,
      name: true,
      _count: {
        select: { members: true },
      },
    },
  })

  const removableRoleIds = roles
    .filter((role) => departmentNames.has(normalizeRoleName(role.name)) && role._count.members === 0)
    .map((role) => role.id)

  if (removableRoleIds.length > 0) {
    await prisma.customRole.deleteMany({
      where: {
        workspaceId,
        id: { in: removableRoleIds },
      },
    })
  }

  return departmentNames
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  const url = new URL(req.url)
  const includePermissions = url.searchParams.get("includePermissions") === "true"

  await ensureWorkspaceDefaultRoles(auth.workspace.id)
  await cleanupUnusedDepartmentNamedRoles(auth.workspace.id)

  const roles = (await prisma.customRole.findMany({
    where: { workspaceId: auth.workspace.id },
    include: includePermissions ? { permissions: true } : undefined,
    orderBy: { createdAt: "asc" },
  })) as CustomRoleListRow[]

  return jsonSuccess({
    roles: roles
      .filter((role: CustomRoleListRow) => !isLegacyReservedRoleName(role.name))
      .sort((a: CustomRoleListRow, b: CustomRoleListRow) => {
      if (a.name.toLowerCase() === "admin") return -1
      if (b.name.toLowerCase() === "admin") return 1
      return a.name.localeCompare(b.name)
    }),
    resources: ROLE_RESOURCES,
    actions: ROLE_ACTIONS,
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = roleCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  const roleNameError = await getRoleNameValidationError(auth.workspace.id, parsed.data.name)
  if (roleNameError) {
    return badRequest(roleNameError)
  }

  const existing = await findCustomRoleByName(auth.workspace.id, parsed.data.name)
  if (existing) {
    return badRequest("Role with this name already exists")
  }

  const role = await prisma.$transaction(async (tx: TransactionClient) => {
    const newRole = await ensureCustomRole(auth.workspace.id, {
      name: parsed.data.name,
      description: parsed.data.description,
      template: "view",
    }, tx)

    if (parsed.data.permissions?.length) {
      await tx.permission.deleteMany({
        where: { roleId: newRole.id, workspaceId: auth.workspace.id },
      })
      await tx.permission.createMany({
        data: parsed.data.permissions.map((p) => ({
          workspaceId: auth.workspace.id,
          roleId: newRole.id,
          resource: p.resource,
          action: p.action,
          allowed: p.allowed,
        })),
      })
    }

    return tx.customRole.findUnique({
      where: { id: newRole.id },
      include: { permissions: true },
    })
  })

  return jsonSuccess({ role }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const roleId = url.searchParams.get("id")
  const action = url.searchParams.get("action")

  if (!roleId) return badRequest("Role ID required")

  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const existing = await prisma.customRole.findFirst({
    where: { id: roleId, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Role not found")
  const isAdminRole = existing.name.trim().toLowerCase() === "admin"

  if (action === "permissions") {
    const parsed = permissionUpdateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    await prisma.$transaction(async (tx: TransactionClient) => {
      await tx.permission.deleteMany({
        where: { roleId, workspaceId: auth.workspace.id },
      })

      await tx.permission.createMany({
        data: parsed.data.permissions.map(p => ({
          workspaceId: auth.workspace.id,
          roleId,
          resource: p.resource,
          action: p.action,
          allowed: p.allowed,
        })),
      })
    })

    const role = await prisma.customRole.findUnique({
      where: { id: roleId },
      include: { permissions: true },
    })

    return jsonSuccess({ role })
  }

  const parsed = roleUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.isDefault !== undefined) {
    return badRequest("isDefault cannot be changed manually")
  }

  if (isAdminRole && parsed.data.name && parsed.data.name.trim().toLowerCase() !== "admin") {
    return badRequest("Admin role name cannot be changed")
  }

  if (parsed.data.name && parsed.data.name.trim().toLowerCase() !== existing.name.trim().toLowerCase()) {
    const roleNameError = await getRoleNameValidationError(auth.workspace.id, parsed.data.name)
    if (roleNameError) {
      return badRequest(roleNameError)
    }
    const duplicate = await findCustomRoleByName(auth.workspace.id, parsed.data.name)
    if (duplicate && duplicate.id !== existing.id) {
      return badRequest("Role with this name already exists")
    }
  }

  const role = await prisma.customRole.update({
    where: { id: roleId },
    data: parsed.data,
    include: { permissions: true },
  })

  return jsonSuccess({ role })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const roleId = url.searchParams.get("id")

  if (!roleId) return badRequest("Role ID required")

  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const existing = await prisma.customRole.findFirst({
    where: { id: roleId, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Role not found")
  if (existing.name.trim().toLowerCase() === "admin") {
    return badRequest("Admin role cannot be deleted")
  }

  const membersUsingRole = await prisma.workspaceMember.count({
    where: { customRoleId: roleId },
  })
  if (membersUsingRole > 0) {
    return badRequest(`${membersUsingRole} member(s) are using this role. Reassign them first.`)
  }

  await prisma.customRole.delete({ where: { id: roleId } })
  return jsonSuccess({ success: true })
})
