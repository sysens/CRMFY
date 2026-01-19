import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/response"

const RESOURCES = [
  "deals", "contacts", "leads", "tasks", "inbox", "analytics", 
  "settings", "members", "pipelines", "automations", "applications",
  "universities", "commissions", "reports", "workflows"
] as const

const ACTIONS = ["view", "create", "edit", "delete", "export"] as const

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

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const includePermissions = url.searchParams.get("includePermissions") === "true"

  const roles = await prisma.customRole.findMany({
    where: { workspaceId: auth.workspace.id },
    include: includePermissions ? { permissions: true } : undefined,
    orderBy: { createdAt: "asc" },
  })

  return jsonSuccess({ 
    roles,
    resources: RESOURCES,
    actions: ACTIONS,
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (auth.member.role !== "admin") {
    return forbidden("Only admins can create roles")
  }

  const parsed = roleCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const role = await prisma.$transaction(async (tx) => {
    const newRole = await tx.customRole.create({
      data: {
        workspaceId: auth.workspace.id,
        name: parsed.data.name,
        description: parsed.data.description,
      },
    })

    if (parsed.data.permissions?.length) {
      await tx.permission.createMany({
        data: parsed.data.permissions.map(p => ({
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

  if (auth.member.role !== "admin") {
    return forbidden("Only admins can update roles")
  }

  const existing = await prisma.customRole.findFirst({
    where: { id: roleId, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Role not found")

  if (action === "permissions") {
    const parsed = permissionUpdateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
    }

    await prisma.$transaction(async (tx) => {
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
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  if (parsed.data.isDefault) {
    await prisma.customRole.updateMany({
      where: { workspaceId: auth.workspace.id, isDefault: true },
      data: { isDefault: false },
    })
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

  if (auth.member.role !== "admin") {
    return forbidden("Only admins can delete roles")
  }

  const existing = await prisma.customRole.findFirst({
    where: { id: roleId, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Role not found")

  const membersUsingRole = await prisma.workspaceMember.count({
    where: { customRoleId: roleId },
  })
  if (membersUsingRole > 0) {
    return badRequest(`${membersUsingRole} member(s) are using this role. Reassign them first.`)
  }

  await prisma.customRole.delete({ where: { id: roleId } })
  return jsonSuccess({ success: true })
})
