import { Prisma, Role } from "@prisma/client"

import { prisma } from "./db"

export const ROLE_RESOURCES = [
  "deals",
  "contacts",
  "leads",
  "tasks",
  "inbox",
  "analytics",
  "settings",
  "members",
  "pipelines",
  "automations",
  "applications",
  "universities",
  "reports",
  "workflows",
] as const

export const ROLE_ACTIONS = ["view", "create", "edit", "delete", "export"] as const

type RoleAction = (typeof ROLE_ACTIONS)[number]
type RoleResource = (typeof ROLE_RESOURCES)[number]

const DEFAULT_LEGACY_PERMISSIONS: Record<"admin" | "manager" | "member", string[]> = {
  admin: [
    "workspace:manage",
    "contacts:view_all",
    "contacts:create",
    "contacts:edit_all",
    "contacts:delete_all",
    "contacts:export",
    "deals:view_all",
    "deals:create",
    "deals:edit_all",
    "deals:delete_all",
    "deals:export",
    "leads:view_all",
    "leads:create",
    "leads:edit_all",
    "leads:delete_all",
    "tasks:view_all",
    "audit:view",
  ],
  manager: [
    "contacts:view_all",
    "contacts:create",
    "contacts:edit_all",
    "deals:view_all",
    "deals:create",
    "deals:edit_all",
    "leads:view_all",
    "leads:create",
    "leads:edit_all",
    "tasks:view_all",
  ],
  member: [
    "contacts:create",
    "leads:create",
    "tasks:view_all",
  ],
}

const LEGACY_PERMISSION_TO_RESOURCE_ACTION: Record<string, { resource: RoleResource; action: RoleAction }> = {
  "workspace:manage": { resource: "settings", action: "edit" },
  "contacts:view_all": { resource: "contacts", action: "view" },
  "contacts:create": { resource: "contacts", action: "create" },
  "contacts:edit_all": { resource: "contacts", action: "edit" },
  "contacts:delete_all": { resource: "contacts", action: "delete" },
  "contacts:export": { resource: "contacts", action: "export" },
  "deals:view_all": { resource: "deals", action: "view" },
  "deals:create": { resource: "deals", action: "create" },
  "deals:edit_all": { resource: "deals", action: "edit" },
  "deals:delete_all": { resource: "deals", action: "delete" },
  "deals:export": { resource: "deals", action: "export" },
  "leads:view_all": { resource: "leads", action: "view" },
  "leads:create": { resource: "leads", action: "create" },
  "leads:edit_all": { resource: "leads", action: "edit" },
  "leads:delete_all": { resource: "leads", action: "delete" },
  "tasks:view_all": { resource: "tasks", action: "view" },
  "audit:view": { resource: "analytics", action: "view" },
}

type DbClient = Prisma.TransactionClient | typeof prisma

function mapLegacyPermission(permission: string): { resource: string; action: string } | null {
  const mapped = LEGACY_PERMISSION_TO_RESOURCE_ACTION[permission]
  if (mapped) return mapped

  const [resource, rawAction] = permission.split(":")
  if (!resource || !rawAction) return null

  const action = rawAction.endsWith("_all") ? rawAction.replace("_all", "") : rawAction
  if (!ROLE_ACTIONS.includes(action as RoleAction)) return null
  if (!ROLE_RESOURCES.includes(resource as RoleResource)) return null

  return { resource, action }
}

function buildAllowedEntriesFromLegacy(permissions: string[]): Array<{ resource: string; action: string }> {
  const unique = new Map<string, { resource: string; action: string }>()

  for (const permission of permissions) {
    const mapped = mapLegacyPermission(permission)
    if (!mapped) continue
    unique.set(`${mapped.resource}:${mapped.action}`, mapped)
  }

  return Array.from(unique.values())
}

function getTemplatePermissions(template: "admin" | "manager" | "member" | "empty"): Array<{ resource: string; action: string }> {
  if (template === "admin") {
    return ROLE_RESOURCES.flatMap((resource) =>
      ROLE_ACTIONS.map((action) => ({ resource, action }))
    )
  }

  if (template === "empty") return []

  return buildAllowedEntriesFromLegacy(DEFAULT_LEGACY_PERMISSIONS[template])
}

export async function findCustomRoleByName(
  workspaceId: string,
  name: string,
  db: DbClient = prisma
) {
  return db.customRole.findFirst({
    where: {
      workspaceId,
      name: {
        equals: name.trim(),
        mode: "insensitive",
      },
    },
  })
}

export async function ensureCustomRole(
  workspaceId: string,
  params: {
    name: string
    description?: string | null
    isDefault?: boolean
    template?: "admin" | "manager" | "member" | "empty"
  },
  db: DbClient = prisma
) {
  const roleName = params.name.trim()
  if (!roleName) {
    throw new Error("Role name is required")
  }

  const existing = await findCustomRoleByName(workspaceId, roleName, db)
  if (existing) return existing

  const role = await db.customRole.create({
    data: {
      workspaceId,
      name: roleName,
      description: params.description ?? null,
      isDefault: params.isDefault ?? false,
    },
  })

  const template = params.template ?? "empty"
  const allowedEntries = getTemplatePermissions(template)

  if (allowedEntries.length > 0) {
    await db.permission.createMany({
      data: allowedEntries.map((entry) => ({
        workspaceId,
        roleId: role.id,
        resource: entry.resource,
        action: entry.action,
        allowed: true,
      })),
      skipDuplicates: true,
    })
  }

  return role
}

export async function ensureWorkspaceAdminRole(
  workspaceId: string,
  db: DbClient = prisma
) {
  const adminRole = await ensureCustomRole(
    workspaceId,
    {
      name: "admin",
      description: "System admin role",
      isDefault: true,
      template: "admin",
    },
    db
  )

  await db.customRole.update({
    where: { id: adminRole.id },
    data: { isDefault: true },
  })

  await db.customRole.updateMany({
    where: {
      workspaceId,
      id: { not: adminRole.id },
      isDefault: true,
    },
    data: {
      isDefault: false,
    },
  })

  const adminPermissions = getTemplatePermissions("admin")
  await db.permission.createMany({
    data: adminPermissions.map((entry) => ({
      workspaceId,
      roleId: adminRole.id,
      resource: entry.resource,
      action: entry.action,
      allowed: true,
    })),
    skipDuplicates: true,
  })

  return adminRole
}

export async function ensureLegacyRoleTemplate(
  workspaceId: string,
  role: Role | "manager",
  db: DbClient = prisma
) {
  if (role === Role.admin) {
    return ensureWorkspaceAdminRole(workspaceId, db)
  }
  if (role === "manager") {
    return ensureCustomRole(workspaceId, { name: "manager", template: "manager" }, db)
  }
  return ensureCustomRole(workspaceId, { name: "member", template: "member" }, db)
}
