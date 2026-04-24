import { type StageType } from "@/lib/shared/prisma-enums"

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
  includeStages?: boolean
}

export interface PipelineCreateInput {
  workspaceId: string
  departmentId?: string | null
  orgUnitId?: string | null
  name: string
}

export interface PipelineUpdateInput {
  name?: string
  departmentId?: string | null
  orgUnitId?: string | null
}

export interface PipelineUpdateMutationData {
  name?: string
  departmentId?: string | null
  orgUnitId?: string | null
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
