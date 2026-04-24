import type { AuthContext } from "./session"
import type { CachedSession } from "./redis-session"
import type { WorkspaceRole } from "@/lib/shared/workspace-role"

export function cachedToAuthContext(cached: CachedSession): AuthContext {
  return {
    session: {
      id: cached.session.id,
      userId: cached.session.userId,
      workspaceId: cached.session.workspaceId,
      ipAddress: cached.session.ipAddress,
      userAgent: cached.session.userAgent,
      expiresAt: new Date(cached.session.expiresAt),
    },
    user: {
      id: cached.user.id,
      email: cached.user.email,
      name: cached.user.name,
      avatarUrl: cached.user.avatarUrl,
      isAdmin: cached.user.isAdmin,
      createdAt: new Date(cached.user.createdAt),
    },
    workspace: cached.workspace
      ? {
          id: cached.workspace.id,
          name: cached.workspace.name,
          hasBranches: cached.workspace.hasBranches,
          structureMode: cached.workspace.structureMode,
          autoAssignLeads: cached.workspace.autoAssignLeads ?? false,
          createdAt: new Date(cached.workspace.createdAt),
        }
      : null,
    membership: cached.membership
      ? {
          workspaceId: cached.membership.workspaceId,
          userId: cached.membership.userId,
          role: cached.membership.role as WorkspaceRole,
          branchId: cached.membership.branchId,
          departmentId: cached.membership.departmentId,
          orgUnitId: cached.membership.orgUnitId ?? null,
          customRoleId: cached.membership.customRoleId ?? null,
          customRoleName: cached.membership.customRoleName?.trim() || null,
        }
      : null,
  }
}
