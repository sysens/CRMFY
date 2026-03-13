import type { AuthContext } from "./auth"
import { Role, type WorkspaceRole } from "@/lib/shared/workspace-role"

const roleRank = {
  custom: 1,
  admin: 2,
} as const

function normalizeRole(role: WorkspaceRole): keyof typeof roleRank {
  return role === Role.admin ? "admin" : "custom"
}

export function hasRole(auth: AuthContext, minRole: WorkspaceRole) {
  if (!auth.membership) return false
  const currentRole = normalizeRole(auth.membership.role)
  const requiredRole = normalizeRole(minRole)
  return roleRank[currentRole] >= roleRank[requiredRole]
}

export function requireRole(auth: AuthContext, minRole: WorkspaceRole) {
  if (!hasRole(auth, minRole)) {
    throw new Error("forbidden")
  }
  return auth
}

export function requireWorkspace(auth: AuthContext, workspaceId: string) {
  if (auth.session.workspaceId !== workspaceId) {
    throw new Error("workspace_mismatch")
  }
  return auth
}
