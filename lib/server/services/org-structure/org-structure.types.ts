export const ORG_UNIT_TYPES = ["ROOT", "BRANCH", "DEPARTMENT", "TEAM", "POSITION", "CUSTOM"] as const

export type OrgUnitTypeValue = (typeof ORG_UNIT_TYPES)[number]
export const WORKSPACE_STRUCTURE_MODES = ["FLAT", "DEPARTMENT_ONLY", "BRANCH_DEPARTMENT", "CUSTOM"] as const
export type WorkspaceStructureModeValue = (typeof WORKSPACE_STRUCTURE_MODES)[number]

export interface OrgUnitManagerRecord {
  id: string
  name: string | null
  email: string
}

export interface OrgUnitCompatibilityRecord {
  branchId: string | null
  departmentId: string | null
}

export interface OrgUnitRecord {
  id: string
  workspaceId: string
  parentId: string | null
  type: OrgUnitTypeValue
  name: string
  managerUserId: string | null
  sortOrder: number
  isActive: boolean
  createdAt: Date
  updatedAt: Date
  manager: OrgUnitManagerRecord | null
  /** Faqat filiallarda bo'ladi */
  address: string | null
  compatibility: OrgUnitCompatibilityRecord
}

export interface OrgStructureWorkspaceRecord {
  id: string
  name: string
  hasBranches: boolean
  structureMode: WorkspaceStructureModeValue
}

export interface OrgStructureMemberRecord {
  id: string
  workspaceId: string
  userId: string
  role: string
  branchId: string | null
  departmentId: string | null
  orgUnitId: string | null
  user: {
    id: string
    name: string | null
    email: string
    avatarUrl: string | null
  }
}

export interface OrgUnitTreeNode extends OrgUnitRecord {
  children: OrgUnitTreeNode[]
}

export interface OrgStructureSnapshot {
  workspace: OrgStructureWorkspaceRecord
  units: OrgUnitTreeNode[]
  flatUnits: OrgUnitRecord[]
  members: OrgStructureMemberRecord[]
}

export interface OrgUnitCreateInput {
  workspaceId: string
  parentId?: string | null
  type: OrgUnitTypeValue
  name: string
  managerUserId?: string | null
  sortOrder?: number
  isActive?: boolean
  branchId?: string | null
  address?: string | null
}

export interface OrgUnitUpdateInput {
  parentId?: string | null
  name?: string
  managerUserId?: string | null
  sortOrder?: number
  isActive?: boolean
  branchId?: string | null
  address?: string | null
}

export interface OrgUnitManagerAssignmentInput {
  workspaceId: string
  orgUnitId: string
  managerUserId: string | null
}

export interface OrgStructureFilters {
  workspaceId: string
  includeInactive?: boolean
}
