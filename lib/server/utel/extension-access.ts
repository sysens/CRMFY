import { isOperatorRoleName, normalizeBusinessName } from "@/lib/shared/business-rules"
import { Role, type WorkspaceRole } from "@/lib/shared/workspace-role"

export interface UtelWorkspaceRoleConfig {
  leadDistributionRoleName: string | null
}

export interface UtelMemberRoleInfo {
  role: WorkspaceRole
  customRole: {
    name: string | null
  } | null
}

export function isUtelOperatorMember(
  member: UtelMemberRoleInfo,
  workspace: UtelWorkspaceRoleConfig | null,
): boolean {
  if (member.role !== Role.custom) {
    return false
  }

  const roleName = member.customRole?.name ?? ""
  const configuredRoleName = workspace?.leadDistributionRoleName?.trim()

  if (configuredRoleName && normalizeBusinessName(roleName) === normalizeBusinessName(configuredRoleName)) {
    return true
  }

  return isOperatorRoleName(roleName)
}

export function canUseUtelSoftphone(
  member: UtelMemberRoleInfo,
  workspace: UtelWorkspaceRoleConfig | null,
): boolean {
  return member.role === Role.admin || isUtelOperatorMember(member, workspace)
}
