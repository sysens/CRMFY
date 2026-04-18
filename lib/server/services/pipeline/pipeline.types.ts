import { type StageType } from "@/lib/shared/prisma-enums"

export interface PipelineRecord {
  id: string
  workspaceId: string
  name: string
  createdAt: Date
  updatedAt: Date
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
  includeStages?: boolean
}

export interface PipelineCreateInput {
  workspaceId: string
  name: string
}

export interface PipelineUpdateInput {
  name?: string
}

export interface PipelineUpdateMutationData {
  name?: string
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
