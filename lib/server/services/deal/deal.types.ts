export interface DealFilters {
  workspaceId: string
  pipelineId?: string
  stageId?: string
  contactId?: string
  ownerId?: string
  status?: string
  q?: string
  leadSource?: string
  leadSourceId?: string
  page?: number
  limit?: number
  cursor?: string | null
}

export interface DealCreateInput {
  workspaceId: string
  title: string
  pipelineId: string
  stageId: string
  contactId?: string
  ownerId?: string
  valueCents?: number
  currency?: string
  leadSourceId?: string
  customFields?: Array<{
    fieldId: string
    value: unknown
  }>
}

export interface CachedDeal {
  id: string
  title: string
  valueCents: number
  currency: string
  pipelineId: string
  stageId: string
  contactId: string | null
  ownerId: string | null
  workspaceId: string
  createdAt: Date
  updatedAt: Date
}

export interface KanbanStage {
  id: string
  name: string
  color: string
  order: number
  stageType: string
  deals: CachedDeal[]
}

export type CachedKanbanBoard = KanbanStage[]
