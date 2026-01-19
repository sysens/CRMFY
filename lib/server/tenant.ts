import { Role } from "@prisma/client"
import type { AuthContext } from "./auth"

const roleRank: Record<Role, number> = {
  [Role.agent]: 1,
  [Role.manager]: 2,
  [Role.admin]: 3,
}

export function hasRole(auth: AuthContext, minRole: Role) {
  if (!auth.membership) return false
  return roleRank[auth.membership.role] >= roleRank[minRole]
}

export function requireRole(auth: AuthContext, minRole: Role) {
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

export function isAgent(auth: AuthContext) {
  if (!auth.membership) return false
  return auth.membership.role === Role.agent
}

export function isManagerOrAdmin(auth: AuthContext) {
  if (!auth.membership) return false
  return auth.membership.role === Role.manager || auth.membership.role === Role.admin
}