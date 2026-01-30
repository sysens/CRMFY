import { Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { getAuth, AuthContext } from "./auth"
import { validateCsrfToken, isMutatingMethod } from "./csrf"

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
  | "tasks:view_all"
  | "audit:view"

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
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
    "audit:view"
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
  agent: [
    "contacts:create",
    "leads:create",
    "tasks:view_all",
  ]
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission)
}

export function isAgent(auth: { membership: { role: Role } | null }): boolean {
  return auth.membership?.role === Role.agent
}

export function getRolePermissions(role: Role): Permission[] {
  return ROLE_PERMISSIONS[role]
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
  
  if (!hasPermission(auth.membership.role, permission)) {
    return { error: `Forbidden: Missing permission ${permission}`, status: 403 }
  }
  
  return { auth }
}

interface EntityWithOwner {
  ownerId?: string | null
}

export function canAccessEntity(
  auth: AuthContext,
  entity: EntityWithOwner,
  permissionAll: Permission
): boolean {
  if (!auth.membership) return false
  if (hasPermission(auth.membership.role, permissionAll)) return true
  if (entity.ownerId === auth.user.id) return true
  return false
}
