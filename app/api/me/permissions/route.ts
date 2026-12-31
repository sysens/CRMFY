import { NextRequest } from "next/server"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { ensureWorkspaceDefaultRoles, ROLE_ACTIONS, ROLE_RESOURCES } from "@/lib/server/custom-roles"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { jsonSuccess } from "@/lib/server/responses"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { getDisabledPermissionResources } from "@/lib/shared/workspace-modules"

type PermissionMatrix = Record<string, Record<string, boolean>>
type CachedPermissionMatrix = {
  expiresAt: number
  permissions: PermissionMatrix
}

const DEFAULT_ROLES_ENSURE_TTL_MS = 5 * 60 * 1000
const PERMISSIONS_CACHE_TTL_MS = 15 * 1000
const defaultRolesEnsuredAtByWorkspace = new Map<string, number>()
const defaultRolesEnsureInFlightByWorkspace = new Map<string, Promise<void>>()
const permissionsByMembershipCache = new Map<string, CachedPermissionMatrix>()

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

function clonePermissions(matrix: PermissionMatrix): PermissionMatrix {
  const clone: PermissionMatrix = {}
  for (const resource of ROLE_RESOURCES) {
    clone[resource] = {}
    for (const action of ROLE_ACTIONS) {
      clone[resource][action] = matrix[resource]?.[action] ?? false
    }
  }
  return clone
}

async function applyModuleGates(workspaceId: string, matrix: PermissionMatrix): Promise<PermissionMatrix> {
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    for (const resource of getDisabledPermissionResources(settings.enabledModules)) {
      if (!matrix[resource]) continue
      for (const action of Object.keys(matrix[resource])) {
        matrix[resource][action] = false
      }
    }
  } catch (error) {
    logger.warn({ err: error, workspaceId }, "[me.permissions] module gate lookup failed")
  }
  return matrix
}

function permissionCacheKey(auth: AuthenticatedContext): string {
  return [
    auth.workspace.id,
    auth.user.id,
    auth.member.role,
    auth.member.customRoleId ?? "default",
  ].join(":")
}

function ensureDefaultRolesSoon(workspaceId: string): void {
  const now = Date.now()
  const lastEnsuredAt = defaultRolesEnsuredAtByWorkspace.get(workspaceId) ?? 0
  if (now - lastEnsuredAt < DEFAULT_ROLES_ENSURE_TTL_MS) {
    return
  }
  if (defaultRolesEnsureInFlightByWorkspace.has(workspaceId)) {
    return
  }

  const ensurePromise = ensureWorkspaceDefaultRoles(workspaceId, prisma)
    .then(() => {
      defaultRolesEnsuredAtByWorkspace.set(workspaceId, Date.now())
    })
    .catch((error) => {
      logger.warn({ err: error, workspaceId }, "[me.permissions] default role ensure failed")
    })
    .finally(() => {
      defaultRolesEnsureInFlightByWorkspace.delete(workspaceId)
    })

  defaultRolesEnsureInFlightByWorkspace.set(workspaceId, ensurePromise)
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  ensureDefaultRolesSoon(auth.workspace.id)

  const cacheKey = permissionCacheKey(auth)
  const cached = permissionsByMembershipCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return jsonSuccess({
      permissions: await applyModuleGates(auth.workspace.id, clonePermissions(cached.permissions)),
    })
  }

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
    // Server bilan bir xil: "Barchasini ko'rish" faqat "Ko'rish" bilan birga kuchga ega
    for (const actions of Object.values(permissions)) {
      actions.view_all = actions.view_all && actions.view
    }
  }

  if (auth.member.role === "admin") {
    for (const resource of ROLE_RESOURCES) {
      for (const action of ROLE_ACTIONS) {
        permissions[resource][action] = true
      }
    }
  }

  if (roleId || auth.member.role === "admin") {
    permissionsByMembershipCache.set(cacheKey, {
      expiresAt: Date.now() + PERMISSIONS_CACHE_TTL_MS,
      permissions: clonePermissions(permissions),
    })
  }

  return jsonSuccess({
    permissions: await applyModuleGates(auth.workspace.id, permissions),
  })
})
