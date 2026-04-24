import { Prisma, PrismaClient } from "@prisma/client"
import { isDocumentRoleName, isManagerRoleName, isOperatorRoleName, isSellerRoleName } from "@/lib/shared/business-rules"

export const ROLE_RESOURCES = [
  "deals",
  "deal_stages",
  "leads",
  "lead_stages",
  "contacts",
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

export const ROLE_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "view_all",
  "create_all",
  "edit_all",
  "delete_all",
] as const

export type CustomRoleDbClient = Prisma.TransactionClient | PrismaClient
type RoleResource = (typeof ROLE_RESOURCES)[number]
type RoleAction = (typeof ROLE_ACTIONS)[number]
type RolePermissionEntry = {
  resource: RoleResource
  action: RoleAction
}

type DefaultWorkspaceRolePreset = {
  name: string
  description: string
  permissions: readonly RolePermissionEntry[]
}

function allow(resource: RoleResource, actions: readonly RoleAction[]): RolePermissionEntry[] {
  return actions.map((action) => ({ resource, action }))
}

const DEFAULT_WORKSPACE_ROLE_PRESETS = [
  {
    name: "Operator",
    description:
      "Call Center operatori uchun: o'ziga biriktirilgan lid, xabar, kontakt va vazifalar bilan ishlaydi.",
    permissions: [
      ...allow("leads", ["view", "create", "edit"]),
      ...allow("lead_stages", ["view"]),
      ...allow("contacts", ["view", "create", "edit"]),
      ...allow("tasks", ["view", "create", "edit"]),
      ...allow("inbox", ["view", "create", "edit"]),
      ...allow("pipelines", ["view"]),
    ],
  },
  {
    name: "Sotuvchi",
    description:
      "Sotuv bo'limi uchun: o'z bitimlarini yuritadi, kontaktlar, xabarlar va vazifalar bilan ishlaydi.",
    permissions: [
      ...allow("deals", ["view", "create", "edit", "export"]),
      ...allow("deal_stages", ["view"]),
      ...allow("contacts", ["view", "create", "edit"]),
      ...allow("tasks", ["view", "create", "edit"]),
      ...allow("inbox", ["view", "create", "edit"]),
      ...allow("pipelines", ["view"]),
      ...allow("analytics", ["view"]),
    ],
  },
  {
    name: "Hujjatchi",
    description:
      "Hujjatlar bo'limi uchun: arizalar, talab qilinadigan hujjatlar va tegishli vazifalarni boshqaradi.",
    permissions: [
      ...allow("applications", ["view", "create", "edit"]),
      ...allow("contacts", ["view", "edit"]),
      ...allow("tasks", ["view", "create", "edit"]),
      ...allow("universities", ["view"]),
    ],
  },
  {
    name: "Menejer",
    description:
      "Bo'lim rahbari uchun: jamoa lid, bitim, inbox, vazifa, analitika va sozlamalarini nazorat qiladi.",
    permissions: [
      ...allow("deals", ["view", "create", "edit", "export", "view_all", "edit_all"]),
      ...allow("deal_stages", ["view", "create", "edit"]),
      ...allow("leads", ["view", "create", "edit", "export", "view_all", "edit_all"]),
      ...allow("lead_stages", ["view", "create", "edit"]),
      ...allow("contacts", ["view", "create", "edit", "export", "view_all", "edit_all"]),
      ...allow("tasks", ["view", "create", "edit", "view_all", "edit_all"]),
      ...allow("inbox", ["view", "create", "edit", "view_all", "create_all", "edit_all"]),
      ...allow("analytics", ["view", "export"]),
      ...allow("reports", ["view", "export"]),
      ...allow("pipelines", ["view", "create", "edit"]),
      ...allow("automations", ["view", "create", "edit"]),
      ...allow("workflows", ["view", "create", "edit"]),
      ...allow("members", ["view", "create", "edit"]),
      ...allow("settings", ["view"]),
    ],
  },
] as const satisfies readonly DefaultWorkspaceRolePreset[]

function getTemplatePermissions(template: "admin" | "view" | "empty"): RolePermissionEntry[] {
  if (template === "admin") {
    return ROLE_RESOURCES.flatMap((resource) =>
      ROLE_ACTIONS.map((action) => ({ resource, action }))
    )
  }

  if (template === "view") {
    return ROLE_RESOURCES.map((resource) => ({ resource, action: "view" }))
  }

  return []
}

function permissionKey(entry: RolePermissionEntry): string {
  return `${entry.resource}:${entry.action}`
}

async function ensureRolePreset(
  workspaceId: string,
  preset: DefaultWorkspaceRolePreset,
  db: CustomRoleDbClient
) {
  const existing = await findCustomRoleByName(workspaceId, preset.name, db)
  const resolvedDescription =
    isOperatorRoleName(preset.name)
      ? "Call Center operatori uchun: o'ziga biriktirilgan lid, xabar, kontakt va vazifalar bilan ishlaydi."
      : isSellerRoleName(preset.name)
        ? "Sotuv bo'limi uchun: o'z bitimlarini yuritadi, kontaktlar, xabarlar va vazifalar bilan ishlaydi."
        : isDocumentRoleName(preset.name)
          ? "Hujjatlar bo'limi uchun: arizalar, talab qilinadigan hujjatlar va tegishli vazifalarni boshqaradi."
          : isManagerRoleName(preset.name)
            ? "Bo'lim rahbari uchun: jamoa lid, bitim, inbox, vazifa, analitika va sozlamalarini nazorat qiladi."
            : preset.description

  const role = existing
    ? await db.customRole.update({
        where: { id: existing.id },
        data: {
          description: resolvedDescription,
          isDefault: false,
        },
      })
    : await db.customRole.create({
        data: {
          workspaceId,
          name: preset.name,
          description: resolvedDescription,
          isDefault: false,
        },
      })

  const allowedKeys = new Set(preset.permissions.map(permissionKey))
  const deniedEntries = ROLE_RESOURCES.flatMap((resource) =>
    ROLE_ACTIONS.map((action) => ({ resource, action }))
  ).filter((entry) => !allowedKeys.has(permissionKey(entry)))

  if (deniedEntries.length > 0) {
    await db.permission.deleteMany({
      where: {
        workspaceId,
        roleId: role.id,
        OR: deniedEntries,
      },
    })
  }

  await Promise.all(
    preset.permissions.map((entry) =>
      db.permission.upsert({
        where: {
          workspaceId_roleId_resource_action: {
            workspaceId,
            roleId: role.id,
            resource: entry.resource,
            action: entry.action,
          },
        },
        update: { allowed: true },
        create: {
          workspaceId,
          roleId: role.id,
          resource: entry.resource,
          action: entry.action,
          allowed: true,
        },
      })
    )
  )

  return role
}

export async function findCustomRoleByName(
  workspaceId: string,
  name: string,
  db: CustomRoleDbClient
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
    template?: "admin" | "view" | "empty"
  },
  db: CustomRoleDbClient
) {
  const roleName = params.name.trim()
  if (!roleName) {
    throw new Error("Role name is required")
  }

  const existing = await findCustomRoleByName(workspaceId, roleName, db)
  if (existing) {
    return existing
  }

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
  db: CustomRoleDbClient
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
    data: {
      name: "Admin",
      description: "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi.",
      isDefault: true,
    },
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
  await Promise.all(
    adminPermissions.map((entry) =>
      db.permission.upsert({
        where: {
          workspaceId_roleId_resource_action: {
            workspaceId,
            roleId: adminRole.id,
            resource: entry.resource,
            action: entry.action,
          },
        },
        update: {
          allowed: true,
        },
        create: {
          workspaceId,
          roleId: adminRole.id,
          resource: entry.resource,
          action: entry.action,
          allowed: true,
        },
      })
    )
  )

  return adminRole
}

export async function ensureWorkspaceDefaultRoles(
  workspaceId: string,
  db: CustomRoleDbClient
) {
  const adminRole = await ensureWorkspaceAdminRole(workspaceId, db)
  const presetRoles = []

  for (const preset of DEFAULT_WORKSPACE_ROLE_PRESETS) {
    const role = await ensureRolePreset(workspaceId, preset, db)
    presetRoles.push(role)
  }

  return [adminRole, ...presetRoles]
}
