import { NextRequest } from "next/server"

import { getAuth, AuthContext } from "./auth"
import { prisma } from "./db"
import { validateCsrfToken, isMutatingMethod } from "./csrf"
import { Role, type WorkspaceRole } from "@/lib/shared/workspace-role"
import { getDisabledPermissionResources, MODULE_PERMISSION_RESOURCES } from "@/lib/shared/workspace-modules"
import { getWorkspaceSettings } from "./workspace-settings"

export type Permission = 
  | "workspace:manage"
  | "contacts:view_all"
  | "contacts:create"
  | "contacts:edit_all"
  | "contacts:delete_all"
  | "contacts:export"
  | "deals:view_all"
  | "deals:create"
  | "deals:edit_all"
  | "deals:delete_all"
  | "deals:export"
  | "leads:view_all"
  | "leads:create"
  | "leads:edit_all"
  | "leads:delete_all"
  | "inbox:view_all"
  | "inbox:create_all"
  | "inbox:edit_all"
  | "inbox:delete_all"
  | "tasks:view_all"
  | "tasks:edit_all"
  | "tasks:delete_all"
  | "audit:view"

const ROLE_PERMISSIONS: Partial<Record<WorkspaceRole, Permission[]>> = {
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
    "inbox:view_all",
    "inbox:create_all",
    "inbox:edit_all",
    "inbox:delete_all",
    "tasks:view_all",
    "tasks:edit_all",
    "tasks:delete_all",
    "audit:view"
  ],
  custom: [],
}

const PERMISSION_TO_RESOURCE_ACTION: Partial<Record<Permission, { resource: string; action: string }>> = {
  "workspace:manage": { resource: "settings", action: "edit" },
  "contacts:view_all": { resource: "contacts", action: "view_all" },
  "contacts:create": { resource: "contacts", action: "create" },
  "contacts:edit_all": { resource: "contacts", action: "edit_all" },
  "contacts:delete_all": { resource: "contacts", action: "delete_all" },
  "contacts:export": { resource: "contacts", action: "export" },
  "deals:view_all": { resource: "deals", action: "view_all" },
  "deals:create": { resource: "deals", action: "create" },
  "deals:edit_all": { resource: "deals", action: "edit_all" },
  "deals:delete_all": { resource: "deals", action: "delete_all" },
  "deals:export": { resource: "deals", action: "export" },
  "leads:view_all": { resource: "leads", action: "view_all" },
  "leads:create": { resource: "leads", action: "create" },
  "leads:edit_all": { resource: "leads", action: "edit_all" },
  "leads:delete_all": { resource: "leads", action: "delete_all" },
  "inbox:view_all": { resource: "inbox", action: "view_all" },
  "inbox:create_all": { resource: "inbox", action: "create_all" },
  "inbox:edit_all": { resource: "inbox", action: "edit_all" },
  "inbox:delete_all": { resource: "inbox", action: "delete_all" },
  "tasks:view_all": { resource: "tasks", action: "view_all" },
  "tasks:edit_all": { resource: "tasks", action: "edit_all" },
  "tasks:delete_all": { resource: "tasks", action: "delete_all" },
  "audit:view": { resource: "analytics", action: "view" },
}

const LEGACY_RESOURCE_FALLBACKS: Record<string, string[]> = {
  deal_stages: ["stages"],
  lead_stages: ["stages"],
}

export interface ResourceActionPermissionCheck {
  resource: string
  action: string
}

export function hasPermission(role: WorkspaceRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

export function getRolePermissions(role: WorkspaceRole): Permission[] {
  return ROLE_PERMISSIONS[role] ?? []
}

async function resolveEffectiveMembership(auth: AuthContext): Promise<{ role: WorkspaceRole; customRoleId: string | null } | null> {
  if (!auth.workspace || !auth.membership) return null

  try {
    const freshMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: auth.workspace.id,
          userId: auth.user.id,
        },
      },
      select: {
        role: true,
        customRoleId: true,
      },
    })

    if (!freshMembership) return null

    return {
      role: freshMembership.role,
      customRoleId: freshMembership.customRoleId ?? null,
    }
  } catch {
    return {
      role: auth.membership.role,
      customRoleId: null,
    }
  }
}

async function resolveCustomRolePermission(
  workspaceId: string,
  role: WorkspaceRole,
  customRoleId: string | null,
  permission: Permission
): Promise<boolean | null> {
  const mappedPermission = PERMISSION_TO_RESOURCE_ACTION[permission]
  if (!mappedPermission) return null

  return resolveResourceActionPermission(
    workspaceId,
    role,
    customRoleId,
    mappedPermission.resource,
    mappedPermission.action
  )
}

async function resolveResourceActionPermission(
  workspaceId: string,
  role: WorkspaceRole,
  customRoleId: string | null,
  resource: string,
  action: string
): Promise<boolean | null> {
  const normalizedRole = role === Role.admin ? "admin" : "custom"

  const customRole = customRoleId
    ? await prisma.customRole.findFirst({
        where: {
          id: customRoleId,
          workspaceId,
        },
        select: { id: true },
      })
    : await prisma.customRole.findFirst({
        where: {
          workspaceId,
          name: normalizedRole,
        },
        select: { id: true },
      })

  if (!customRole) return null

  const findPermission = async (resourceName: string) => {
    return prisma.permission.findUnique({
      where: {
        workspaceId_roleId_resource_action: {
          workspaceId,
          roleId: customRole.id,
          resource: resourceName,
          action,
        },
      },
      select: { allowed: true },
    })
  }

  const directPermission = await findPermission(resource)
  if (directPermission) {
    return directPermission.allowed
  }

  const legacyFallbacks = LEGACY_RESOURCE_FALLBACKS[resource] ?? []
  for (const fallbackResource of legacyFallbacks) {
    const fallbackPermission = await findPermission(fallbackResource)
    if (fallbackPermission) {
      return fallbackPermission.allowed
    }
  }

  if (normalizedRole === "admin") {
    return true
  }

  return false
}

/**
 * Ixtiyoriy modulga tegishli resurs (masalan "applications") modul o'chiq bo'lsa
 * hech kimga — hatto adminga ham — ruxsat berilmaydi.
 */
export async function isResourceDisabledByModule(workspaceId: string, resource: string): Promise<boolean> {
  if (!MODULE_PERMISSION_RESOURCES.has(resource)) return false
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    return getDisabledPermissionResources(settings.enabledModules).has(resource)
  } catch {
    return false
  }
}

export async function hasResourceActionForAuth(
  auth: AuthContext,
  resource: string,
  action: string
): Promise<boolean> {
  if (!auth.workspace || !auth.membership) return false
  if (await isResourceDisabledByModule(auth.workspace.id, resource)) return false

  const effectiveMembership = await resolveEffectiveMembership(auth)
  if (!effectiveMembership) return false

  const resourcePermission = await resolveResourceActionPermission(
    auth.workspace.id,
    effectiveMembership.role,
    effectiveMembership.customRoleId,
    resource,
    action
  )

  if (resourcePermission !== null) {
    return resourcePermission
  }

  return effectiveMembership.role === Role.admin
}

export async function hasAnyResourceActionForAuth(
  auth: AuthContext,
  requestedChecks: ReadonlyArray<ResourceActionPermissionCheck>
): Promise<boolean> {
  if (!auth.workspace || !auth.membership || requestedChecks.length === 0) return false

  const workspaceId = auth.workspace.id
  const moduleDisabled = await Promise.all(
    requestedChecks.map((check) => isResourceDisabledByModule(workspaceId, check.resource))
  )
  const checks = requestedChecks.filter((_, index) => !moduleDisabled[index])
  if (checks.length === 0) return false

  const effectiveMembership = await resolveEffectiveMembership(auth)
  if (!effectiveMembership) return false

  const normalizedRole = effectiveMembership.role === Role.admin ? "admin" : "custom"
  const customRole = effectiveMembership.customRoleId
    ? await prisma.customRole.findFirst({
        where: {
          id: effectiveMembership.customRoleId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true },
      })
    : await prisma.customRole.findFirst({
        where: {
          workspaceId: auth.workspace.id,
          name: normalizedRole,
        },
        select: { id: true },
      })

  if (!customRole) {
    return effectiveMembership.role === Role.admin
  }

  const resources = new Set<string>()
  const actions = new Set<string>()
  for (const check of checks) {
    resources.add(check.resource)
    actions.add(check.action)
    for (const fallbackResource of LEGACY_RESOURCE_FALLBACKS[check.resource] ?? []) {
      resources.add(fallbackResource)
    }
  }

  const permissions = await prisma.permission.findMany({
    where: {
      workspaceId: auth.workspace.id,
      roleId: customRole.id,
      resource: { in: Array.from(resources) },
      action: { in: Array.from(actions) },
    },
    select: {
      resource: true,
      action: true,
      allowed: true,
    },
  })

  const permissionByKey = new Map(
    permissions.map((permission) => [
      `${permission.resource}:${permission.action}`,
      permission.allowed,
    ])
  )

  for (const check of checks) {
    const directPermission = permissionByKey.get(`${check.resource}:${check.action}`)
    if (directPermission !== undefined) {
      if (directPermission) return true
      continue
    }

    const legacyFallbacks = LEGACY_RESOURCE_FALLBACKS[check.resource] ?? []
    const fallbackPermission = legacyFallbacks
      .map((resource) => permissionByKey.get(`${resource}:${check.action}`))
      .find((allowed) => allowed !== undefined)
    if (fallbackPermission !== undefined) {
      if (fallbackPermission) return true
      continue
    }

    if (normalizedRole === "admin") {
      return true
    }
  }

  return false
}

export async function canViewAnalyticsForAuth(auth: AuthContext): Promise<boolean> {
  if (!auth.workspace || !auth.membership) return false
  if (auth.membership.role === Role.admin || auth.user.isAdmin) return true
  return hasResourceActionForAuth(auth, "analytics", "view")
}

export async function hasIntegrationSettingsAccessForAuth(
  auth: AuthContext,
  action: "view" | "edit",
  options?: {
    /**
     * The route only manages the caller's OWN personal channel account (e.g. their
     * WhatsApp Web / Telegram user session). Inbox users may manage those.
     */
    personalAccount?: boolean
  }
): Promise<boolean> {
  if (await hasResourceActionForAuth(auth, "settings", action)) {
    return true
  }

  // Workspace-level integrations (shared channel accounts: connect / disconnect / tokens)
  // require settings:edit (workspace admins have it by default via hasResourceActionForAuth);
  // inbox:edit (operators) is not enough.
  if (action === "edit" && !options?.personalAccount) {
    return false
  }

  return hasResourceActionForAuth(auth, "inbox", action)
}

export async function hasPermissionForAuth(auth: AuthContext, permission: Permission): Promise<boolean> {
  if (!auth.workspace || !auth.membership) return false

  const effectiveMembership = await resolveEffectiveMembership(auth)
  if (!effectiveMembership) return false

  const customPermission = await resolveCustomRolePermission(
    auth.workspace.id,
    effectiveMembership.role,
    effectiveMembership.customRoleId,
    permission
  )

  const allowed = customPermission ?? hasPermission(effectiveMembership.role, permission)
  const [resource, action] = permission.split(":")
  if (!allowed || action !== "view_all" || effectiveMembership.role === Role.admin) return allowed

  // "Barchasini ko'rish" bo'limni ochmaydi: u faqat "Ko'rish" bilan birga kuchga ega
  return (
    (await resolveResourceActionPermission(
      auth.workspace.id,
      effectiveMembership.role,
      effectiveMembership.customRoleId,
      resource,
      "view"
    )) ?? false
  )
}

interface CheckPermissionOptions {
  skipCsrf?: boolean
}

export async function checkPermission(
  req: NextRequest, 
  permission: Permission, 
  options?: CheckPermissionOptions
) {
  if (!options?.skipCsrf && isMutatingMethod(req.method)) {
    const csrfValid = await validateCsrfToken(req)
    if (!csrfValid.valid) {
      return { error: "Invalid CSRF token", status: 403 }
    }
  }

  const auth = await getAuth(req)
  if (!auth) return { error: "Unauthorized", status: 401 }
  
  if (!auth.membership) return { error: "Forbidden: No workspace membership", status: 403 }
  
  if (!(await hasPermissionForAuth(auth, permission))) {
    return { error: `Forbidden: Missing permission ${permission}`, status: 403 }
  }
  
  return { auth }
}

interface EntityWithOwner {
  ownerId?: string | null
}

export async function canAccessEntity(
  auth: AuthContext,
  entity: EntityWithOwner,
  permissionAll: Permission
) {
  if (!auth.membership) return false
  if (await hasPermissionForAuth(auth, permissionAll)) return true
  if (entity.ownerId === auth.user.id) return true
  return false
}
