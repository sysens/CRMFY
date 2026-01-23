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
