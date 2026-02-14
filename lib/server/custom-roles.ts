import { Prisma } from "@prisma/client"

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

type DbClient = Prisma.TransactionClient | typeof prisma

function getTemplatePermissions(template: "admin" | "custom" | "empty"): Array<{ resource: string; action: string }> {
  if (template === "admin") {
    return ROLE_RESOURCES.flatMap((resource) =>
      ROLE_ACTIONS.map((action) => ({ resource, action }))
    )
  }

  return []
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
    template?: "admin" | "custom" | "empty"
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

export async function ensureWorkspaceCustomRole(
  workspaceId: string,
  db: DbClient = prisma
) {
  return ensureCustomRole(
    workspaceId,
    {
      name: "custom",
      description: "Default custom role",
      isDefault: false,
      template: "custom",
    },
    db
  )
}
