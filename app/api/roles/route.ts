import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, recordAuditLog } from "@/lib/server/audit-logger"
import {
  ensureCustomRole,
  ensureWorkspaceDefaultRoles,
  evaluateRoleEdit,
  findCustomRoleByName,
  isAdminRoleName,
  isLegacyReservedRoleName,
  ROLE_ACTIONS,
  ROLE_RESOURCES,
  type RolePolicyDecision,
} from "@/lib/server/custom-roles"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { getDisabledPermissionResources } from "@/lib/shared/workspace-modules"
import { Role } from "@/lib/shared/workspace-role"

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

const MAX_PERMISSION_ENTRIES = ROLE_RESOURCES.length * ROLE_ACTIONS.length

// resource/action faqat ma'lum katalogdan bo'lishi mumkin (custom-roles-core.ts — yagona manba).
const permissionEntrySchema = z.object({
  resource: z.enum(ROLE_RESOURCES),
  action: z.enum(ROLE_ACTIONS),
  allowed: z.boolean(),
})

const permissionListSchema = z.array(permissionEntrySchema).max(MAX_PERMISSION_ENTRIES * 2)

const roleNameSchema = z
  .string({ error: "Rol nomini kiriting" })
  .trim()
  .min(1, "Rol nomini kiriting")
  .max(50, "Rol nomi 50 ta belgidan oshmasin")
const roleDescriptionSchema = z.string().max(500, "Rol tavsifi 500 ta belgidan oshmasin").optional().nullable()

const roleCreateSchema = z.object({
  name: roleNameSchema,
  description: roleDescriptionSchema,
  permissions: permissionListSchema.optional(),
})

const roleUpdateSchema = z.object({
  name: roleNameSchema.optional(),
  description: roleDescriptionSchema,
  isDefault: z.boolean().optional(),
})

const permissionUpdateSchema = z.object({
  permissions: permissionListSchema,
})

type PermissionEntry = z.infer<typeof permissionEntrySchema>

const DEPARTMENT_NAME_AS_ROLE_ERROR =
  "Bu nom bo'lim nomi. Rol uchun Operator, Sotuvchi, Menejer kabi vazifa/ruxsat nomini kiriting."

function normalizeRoleName(name: string) {
  return name.trim().toLowerCase()
}

/** Bir xil resource:action takrorlansa oxirgisi olinadi (createMany unique xatosining oldini oladi). */
function dedupePermissions(entries: PermissionEntry[]): PermissionEntry[] {
  const byKey = new Map<string, PermissionEntry>()
  for (const entry of entries) {
    byKey.set(`${entry.resource}:${entry.action}`, entry)
  }
  return Array.from(byKey.values())
}

async function getHiddenResources(workspaceId: string) {
  const settings = await getWorkspaceSettings(workspaceId)
  return getDisabledPermissionResources(settings.enabledModules)
}

/**
 * Rol ruxsatlarini yangisiga almashtiradi. O'chirilgan modul resurslari ro'yxatda ko'rsatilmaydi va
 * so'rovda kelmaydi — ularning ruxsatlari modul qayta yoqilganda yo'qolib qolmasligi uchun saqlanadi.
 */
async function replacePermissions(
  tx: TransactionClient,
  input: { workspaceId: string; roleId: string; permissions: PermissionEntry[]; hiddenResources: Set<string> }
) {
  const { workspaceId, roleId, permissions, hiddenResources } = input
  const submitted = new Set<string>(permissions.map((p) => p.resource))
  const untouched = [...hiddenResources].filter((resource) => !submitted.has(resource))

  await tx.permission.deleteMany({
    where: { roleId, workspaceId, resource: { notIn: untouched } },
  })

  if (permissions.length > 0) {
    await tx.permission.createMany({
      data: permissions.map((p) => ({
        workspaceId,
        roleId,
        resource: p.resource,
        action: p.action,
        allowed: p.allowed,
      })),
    })
  }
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
    return "Bu rol nomi tizim uchun band. Boshqa nom kiriting."
  }

  if (isAdminRoleName(name)) {
    return "Admin nomi tizim roli uchun band"
  }

  const departmentNames = await getWorkspaceDepartmentRoleNames(workspaceId)
  if (departmentNames.has(normalizeRoleName(name))) {
    return DEPARTMENT_NAME_AS_ROLE_ERROR
  }

  return null
}

/**
 * So'rov yuboruvchining hozirgi (keshlanmagan) a'zoligi va unga amalda qo'llanadigan rol ID si.
 * permissions.ts dagi resolve mantiqiga mos: customRoleId bo'lmasa "admin"/"custom" nomli rol.
 */
async function resolveActor(auth: AuthenticatedContext) {
  const membership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: auth.workspace.id,
        userId: auth.user.id,
      },
    },
    select: { role: true, customRoleId: true },
  })

  const role = membership?.role ?? null
  let effectiveRoleId = membership?.customRoleId ?? null

  if (membership && !effectiveRoleId) {
    const fallbackRole = await prisma.customRole.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        name: role === Role.admin ? "admin" : "custom",
      },
      select: { id: true },
    })
    effectiveRoleId = fallbackRole?.id ?? null
  }

  return {
    isWorkspaceAdmin: role === Role.admin,
    effectiveRoleId,
  }
}

function policyErrorResponse(decision: Exclude<RolePolicyDecision, { allowed: true }>) {
  return decision.status === 403 ? forbidden(decision.reason) : badRequest(decision.reason)
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  // "Xodimlar" bo'limiga rollar ro'yxati kerak, ruxsatlar matritsasi esa faqat sozlamalarni ko'ra oladiganlarga
  const canViewSettings = await hasResourceActionForAuth(auth, "settings", "view")
  if (!canViewSettings && !(await hasResourceActionForAuth(auth, "members", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  const url = new URL(req.url)
  const includePermissions = canViewSettings && url.searchParams.get("includePermissions") === "true"

  // Faqat yetishmayotgan admin/preset rollarni yaratadi — mavjud rollarga tegmaydi, hech narsa o'chirilmaydi.
  await ensureWorkspaceDefaultRoles(auth.workspace.id)

  const roles = (await prisma.customRole.findMany({
    where: { workspaceId: auth.workspace.id },
    include: includePermissions ? { permissions: true } : undefined,
    orderBy: { createdAt: "asc" },
  })) as CustomRoleListRow[]
  const actor = await resolveActor(auth)
  const hiddenResources = await getHiddenResources(auth.workspace.id)

  return jsonSuccess({
    roles: roles
      .filter((role: CustomRoleListRow) => !isLegacyReservedRoleName(role.name))
      .sort((a: CustomRoleListRow, b: CustomRoleListRow) => {
        if (isAdminRoleName(a.name)) return -1
        if (isAdminRoleName(b.name)) return 1
        return a.name.localeCompare(b.name)
      })
      .map((role: CustomRoleListRow) => {
        const isSystem = isAdminRoleName(role.name)
        const isCurrentUserRole = actor.effectiveRoleId === role.id
        return {
          ...role,
          isSystem,
          isCurrentUserRole,
          isLocked: isSystem || (isCurrentUserRole && !actor.isWorkspaceAdmin),
        }
      }),
    resources: ROLE_RESOURCES.filter((resource) => !hiddenResources.has(resource)),
    actions: ROLE_ACTIONS,
    viewer: {
      isWorkspaceAdmin: actor.isWorkspaceAdmin,
      roleId: actor.effectiveRoleId,
    },
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = roleCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0].message, parsed.error.flatten().fieldErrors)
  }

  const roleNameError = await getRoleNameValidationError(auth.workspace.id, parsed.data.name)
  if (roleNameError) {
    return badRequest(roleNameError)
  }

  const existing = await findCustomRoleByName(auth.workspace.id, parsed.data.name)
  if (existing) {
    return badRequest("Bunday nomli rol allaqachon mavjud")
  }

  const permissions = parsed.data.permissions ? dedupePermissions(parsed.data.permissions) : []

  const role = await prisma.$transaction(async (tx: TransactionClient) => {
    const newRole = await ensureCustomRole(auth.workspace.id, {
      name: parsed.data.name,
      description: parsed.data.description,
      template: "view",
    }, tx)

    if (permissions.length > 0) {
      await replacePermissions(tx, {
        workspaceId: auth.workspace.id,
        roleId: newRole.id,
        permissions,
        // Yangi rolda saqlab qolinadigan ruxsat yo'q: shablon bergan yashirin modul ruxsatlari ham o'chadi
        hiddenResources: new Set<string>(),
      })
    }

    return tx.customRole.findUnique({
      where: { id: newRole.id },
      include: { permissions: true },
    })
  })

  if (role) {
    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: AuditAction.CREATE,
      entityType: "custom_role",
      entityId: role.id,
      payload: {
        name: role.name,
        allowedPermissions: permissions.filter((p) => p.allowed).map((p) => `${p.resource}:${p.action}`),
      },
      req,
    })
  }

  return jsonSuccess({ role }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const roleId = url.searchParams.get("id")
  const action = url.searchParams.get("action")

  if (!roleId) return badRequest("Rol tanlanmagan")

  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const existing = await prisma.customRole.findFirst({
    where: { id: roleId, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Rol topilmadi")

  const actor = await resolveActor(auth)
  const decision = evaluateRoleEdit({
    roleId: existing.id,
    roleName: existing.name,
    actorIsWorkspaceAdmin: actor.isWorkspaceAdmin,
    actorEffectiveRoleId: actor.effectiveRoleId,
  })
  if (!decision.allowed) {
    return policyErrorResponse(decision)
  }

  if (action === "permissions") {
    const parsed = permissionUpdateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Ruxsatlar ro'yxati noto'g'ri. Sahifani yangilab, qayta urinib ko'ring.", parsed.error.flatten().fieldErrors)
    }

    const permissions = dedupePermissions(parsed.data.permissions)
    const hiddenResources = await getHiddenResources(auth.workspace.id)

    await prisma.$transaction((tx: TransactionClient) =>
      replacePermissions(tx, { workspaceId: auth.workspace.id, roleId, permissions, hiddenResources })
    )

    const role = await prisma.customRole.findFirst({
      where: { id: roleId, workspaceId: auth.workspace.id },
      include: { permissions: true },
    })

    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: AuditAction.UPDATE,
      entityType: "custom_role_permissions",
      entityId: roleId,
      payload: {
        name: existing.name,
        allowedPermissions: permissions.filter((p) => p.allowed).map((p) => `${p.resource}:${p.action}`),
      },
      req,
    })

    return jsonSuccess({ role })
  }

  const parsed = roleUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0].message, parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.isDefault !== undefined) {
    return badRequest("Standart rol belgisini qo'lda o'zgartirib bo'lmaydi")
  }

  if (parsed.data.name && normalizeRoleName(parsed.data.name) !== normalizeRoleName(existing.name)) {
    const roleNameError = await getRoleNameValidationError(auth.workspace.id, parsed.data.name)
    if (roleNameError) {
      return badRequest(roleNameError)
    }
    const duplicate = await findCustomRoleByName(auth.workspace.id, parsed.data.name)
    if (duplicate && duplicate.id !== existing.id) {
      return badRequest("Bunday nomli rol allaqachon mavjud")
    }
  }

  const role = await prisma.$transaction(async (tx: TransactionClient) => {
    if (parsed.data.name !== undefined) {
      // Lid taqsimoti rolni nomi bo'yicha topadi — eski nom qolib ketsa yangi lidlar hech kimga bormaydi
      await tx.workspace.updateMany({
        where: { id: auth.workspace.id, leadDistributionRoleName: { equals: existing.name, mode: "insensitive" } },
        data: { leadDistributionRoleName: parsed.data.name },
      })
    }

    return tx.customRole.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      },
      include: { permissions: true },
    })
  })

  return jsonSuccess({ role })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const roleId = url.searchParams.get("id")

  if (!roleId) return badRequest("Rol tanlanmagan")

  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const existing = await prisma.customRole.findFirst({
    where: { id: roleId, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Rol topilmadi")

  const actor = await resolveActor(auth)
  const decision = evaluateRoleEdit({
    roleId: existing.id,
    roleName: existing.name,
    actorIsWorkspaceAdmin: actor.isWorkspaceAdmin,
    actorEffectiveRoleId: actor.effectiveRoleId,
  })
  if (!decision.allowed) {
    return policyErrorResponse(decision)
  }

  const membersUsingRole = await prisma.workspaceMember.count({
    where: { workspaceId: auth.workspace.id, customRoleId: roleId },
  })
  if (membersUsingRole > 0) {
    return badRequest(`Bu rol ${membersUsingRole} ta xodimga biriktirilgan. Avval ularga boshqa rol bering.`)
  }

  // O'chirilgan preset rol shu audit yozuvi tufayli qayta yaratilmaydi, shuning uchun ikkalasi birga saqlanadi
  await prisma.$transaction(async (tx: TransactionClient) => {
    await tx.customRole.delete({ where: { id: existing.id } })
    await recordAuditLog(
      {
        workspaceId: auth.workspace.id,
        userId: auth.user.id,
        action: AuditAction.DELETE,
        entityType: "custom_role",
        entityId: existing.id,
        payload: { name: existing.name },
        req,
      },
      { db: tx, strict: true }
    )
  })

  return jsonSuccess({ success: true })
})
