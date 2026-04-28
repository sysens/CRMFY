import type { AuthContext } from "@/lib/server/auth"
import { Role } from "@/lib/shared/workspace-role"

export function isWorkspaceRootAdmin(auth: AuthContext): boolean {
  return auth.membership?.role === Role.admin
}

export function requireWorkspaceRootAdmin(auth: AuthContext): void {
  if (!isWorkspaceRootAdmin(auth)) {
    throw new Error("Only workspace root admin can manage this integration")
  }
}
