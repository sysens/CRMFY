import { LeadSource } from "@prisma/client"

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

export interface LeadSourceWithCounts extends LeadSource {
  _count?: {
    contacts: number
    deals: number
  }
}
