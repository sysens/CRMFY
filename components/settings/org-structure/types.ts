export interface OrgStructureMember {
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

export type OrgUnitType = "ROOT" | "BRANCH" | "DEPARTMENT" | "TEAM" | "POSITION" | "CUSTOM"
export type EditableOrgUnitType = Exclude<OrgUnitType, "ROOT">

export interface OrgUnitData {
  id: string
  workspaceId: string
  parentId: string | null
  type: OrgUnitType
  name: string
  managerUserId: string | null
  sortOrder: number
  isActive: boolean
  address: string | null
  compatibility: {
    branchId: string | null
    departmentId: string | null
  }
}

export interface OrgUnitTreeData extends OrgUnitData {
  children: OrgUnitTreeData[]
  manager: {
    id: string
    name: string | null
    email: string
  } | null
}

export interface OrgStructureResponse {
  units: OrgUnitTreeData[]
  flatUnits: OrgUnitTreeData[]
  members: OrgStructureMember[]
}

export interface OrgUnitFormValues {
  type: EditableOrgUnitType
  name: string
  parentId: string | null
  branchId: string | null
  managerUserId: string | null
  sortOrder: number
  isActive: boolean
  address: string | null
}
