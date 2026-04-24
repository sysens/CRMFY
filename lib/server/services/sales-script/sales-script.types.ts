export interface SalesScriptNodeInput {
  id?: string
  parentId?: string | null
  type: "question" | "instruction" | "objection_handler" | "close"
  title: string
  content: string
  order?: number
  options?: Array<{ label: string; nextNodeId?: string }>
  tags?: string[]
}

export interface SalesScriptCreateInput {
  workspaceId: string
  name: string
  description?: string
  isActive?: boolean
  nodes?: SalesScriptNodeInput[]
}

export interface SalesScriptUpdateInput {
  name?: string
  description?: string | null
  isActive?: boolean
  nodes?: SalesScriptNodeInput[]
}

export interface SalesScriptListFilters {
  workspaceId: string
  activeOnly?: boolean
}
