import { Prisma, PrismaClient } from "@prisma/client"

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

export const ROLE_ACTIONS = ["view", "create", "edit", "delete", "export"] as const

export type CustomRoleDbClient = Prisma.TransactionClient | PrismaClient

function getTemplatePermissions(template: "admin" | "view" | "empty"): Array<{ resource: string; action: string }> {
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
