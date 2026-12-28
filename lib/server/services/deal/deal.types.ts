export interface DealFilters {
  workspaceId: string
  pipelineId?: string
  stageId?: string
  contactId?: string
  ownerId?: string
  branchId?: string
  status?: string
  q?: string
  leadSource?: string
  leadSourceId?: string
  page?: number
  limit?: number
  cursor?: string | null
}

export interface DealDateRangeFilter {
  field: "createdAt" | "closedAt"
  start: Date
  end: Date
}

export interface DealKanbanFilters {
  workspaceId: string
  pipelineId?: string
  stageId?: string
  ownerId?: string
  branchId?: string
  leadSourceId?: string
  status?: string
  search?: string
  showClosed?: boolean
  dateRange?: DealDateRangeFilter | null
  /** Faqat bitta ustun (stageId) uchun keyingi sahifa */
  cursor?: string | null
  /** Har bir ustun uchun kartalar soni */
  limit?: number
}

export interface DealCreateInput {
  workspaceId: string
  title: string
  pipelineId: string
  stageId: string
  orgUnitId?: string | null
  contactId?: string
  ownerId?: string
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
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
  status?: string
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

export interface DealBulkUpdateInput {
  stageId?: string
  orgUnitId?: string | null
  ownerId?: string | null
  status?: string
}

export interface DealExportFilters extends DealFilters {
  includeCustomFields?: boolean
}

export interface ExportedDeal {
  id: string
  title: string
  value: number
  currency: string
  status: string
  stageName: string
  pipelineName: string
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  ownerName: string | null
  ownerEmail: string | null
  leadSource: string | null
  createdAt: string
  updatedAt: string
}
