import { type StageType } from "@/lib/shared/prisma-enums"

/** Voronka maqsadi (Pipeline.entityType) — nom bo'yicha taxmin qilinmaydi */
export const PIPELINE_ENTITY_TYPES = ["deals", "leads", "applications"] as const
export type PipelineEntityType = (typeof PIPELINE_ENTITY_TYPES)[number]

export const PIPELINE_NAME_MAX_LENGTH = 100
export const PIPELINE_NAME_TOO_LONG_MESSAGE = `Voronka nomi ${PIPELINE_NAME_MAX_LENGTH} belgidan oshmasligi kerak`

export function isPipelineEntityType(value: unknown): value is PipelineEntityType {
  return typeof value === "string" && (PIPELINE_ENTITY_TYPES as readonly string[]).includes(value)
}

export interface PipelineRecord {
  id: string
  workspaceId: string
  departmentId: string | null
  orgUnitId: string | null
  name: string
  createdAt: Date
}

export interface StageRecord {
  id: string
  workspaceId: string
  pipelineId: string
  name: string
  color: string | null
  order: number | null
  stageType: StageType
  maxInactiveDays: number
  createdAt: Date
  updatedAt: Date
}

export interface PipelineFilters {
  workspaceId: string
  departmentId?: string | null
  orgUnitId?: string | null
}

export interface PipelineCreateInput {
  workspaceId: string
  departmentId?: string | null
  orgUnitId?: string | null
  name: string
  entityType?: PipelineEntityType
}

export interface PipelineCreator {
  creatorId: string
  creatorName: string | null
  workspaceName: string
}

export interface PipelineUpdateInput {
  name?: string
  departmentId?: string | null
  orgUnitId?: string | null
  entityType?: PipelineEntityType
}

export interface PipelineUpdateMutationData {
  name?: string
  departmentId?: string | null
  orgUnitId?: string | null
  entityType?: PipelineEntityType
}

export interface PipelineWithStages extends PipelineRecord {
  stages: StageRecord[]
}

export interface StageCreateInput {
  workspaceId: string
  pipelineId: string
  name: string
  color?: string
  order: number
  stageType?: StageType
  maxInactiveDays?: number
  creatorId: string
  creatorName: string | null
  workspaceName: string
  pipelineName: string
}

export interface PipelineStageCreateInput {
  name: string
  color?: string
  order: number
  stageType?: StageType
  maxInactiveDays?: number
  creatorId: string
  creatorName: string | null
  workspaceName: string
  pipelineName: string
}
