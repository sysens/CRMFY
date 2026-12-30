export interface LeadSourceRecord {
  id: string
  workspaceId: string
  name: string
  slug: string
  active: boolean
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface LeadSourceFilters {
  workspaceId: string
  active?: boolean
  includeCounts?: boolean
}

export interface LeadSourceCreateInput {
  workspaceId: string
  name: string
  slug: string
  active?: boolean
}

export interface LeadSourceUpdateInput {
  name?: string
  slug?: string
  active?: boolean
}

export interface LeadSourceUpdateMutationData {
  name?: string
  slug?: string
  active?: boolean
}

export interface LeadSourceWithCounts extends LeadSourceRecord {
  _count?: {
    contacts: number
    deals: number
    leads: number
  }
}
