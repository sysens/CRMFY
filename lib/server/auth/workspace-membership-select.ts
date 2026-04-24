import type { Prisma } from "@prisma/client"

export const authWorkspaceSelect = {
  id: true,
  name: true,
  hasBranches: true,
  structureMode: true,
  autoAssignLeads: true,
  createdAt: true,
} as const satisfies Prisma.WorkspaceSelect

export const authCustomRoleSelect = {
  id: true,
  name: true,
} as const satisfies Prisma.CustomRoleSelect

export const authMembershipSelect = {
  workspaceId: true,
  userId: true,
  role: true,
  branchId: true,
  departmentId: true,
  orgUnitId: true,
  customRoleId: true,
  workspace: {
    select: authWorkspaceSelect,
  },
  customRole: {
    select: authCustomRoleSelect,
  },
} as const satisfies Prisma.WorkspaceMemberSelect

export type AuthMembershipRecord = Prisma.WorkspaceMemberGetPayload<{
  select: typeof authMembershipSelect
}>
