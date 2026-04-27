import { NextRequest } from "next/server"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { ensureWorkspaceDefaultRoles, ROLE_ACTIONS, ROLE_RESOURCES } from "@/lib/server/custom-roles"
import { prisma } from "@/lib/server/db"
import { jsonSuccess } from "@/lib/server/responses"

type PermissionMatrix = Record<string, Record<string, boolean>>

const DEFAULT_ROLES_ENSURE_TTL_MS = 5 * 60 * 1000
const defaultRolesEnsuredAtByWorkspace = new Map<string, number>()

function buildEmptyPermissions(): PermissionMatrix {
  const matrix: PermissionMatrix = {}
  for (const resource of ROLE_RESOURCES) {
    matrix[resource] = {}
    for (const action of ROLE_ACTIONS) {
      matrix[resource][action] = false
    }
  }
  return matrix
}

async function ensureDefaultRolesOnce(workspaceId: string): Promise<void> {
  const now = Date.now()
  const lastEnsuredAt = defaultRolesEnsuredAtByWorkspace.get(workspaceId) ?? 0
  if (now - lastEnsuredAt < DEFAULT_ROLES_ENSURE_TTL_MS) {
    return
  }

  await ensureWorkspaceDefaultRoles(workspaceId, prisma)
  defaultRolesEnsuredAtByWorkspace.set(workspaceId, now)
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  await ensureDefaultRolesOnce(auth.workspace.id)

  const permissions = buildEmptyPermissions()

  let roleId = auth.member.customRoleId ?? null
  if (!roleId) {
    const fallbackRoleName = auth.member.role === "admin" ? "admin" : "custom"
    const fallbackRole = await prisma.customRole.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        name: fallbackRoleName,
      },
      select: { id: true },
    })
    roleId = fallbackRole?.id ?? null
  }

  if (roleId) {
    const rolePermissions = await prisma.permission.findMany({
      where: {
        workspaceId: auth.workspace.id,
        roleId,
      },
      select: {
        resource: true,
        action: true,
        allowed: true,
      },
    })

    for (const permission of rolePermissions) {
      if (permissions[permission.resource]?.[permission.action] !== undefined) {
        permissions[permission.resource][permission.action] = permission.allowed
      }
    }
  }

  if (auth.member.role === "admin") {
    for (const resource of ROLE_RESOURCES) {
      for (const action of ROLE_ACTIONS) {
        permissions[resource][action] = true
      }
    }
  }

  return jsonSuccess({
    permissions,
  })
})
