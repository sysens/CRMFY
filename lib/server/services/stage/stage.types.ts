import { Stage, StageType } from "@prisma/client"

export interface StageFilters {
  workspaceId: string
  pipelineId?: string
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

export interface StageUpdateInput {
  name?: string
  color?: string
  order?: number
  stageType?: StageType
  maxInactiveDays?: number
}

export interface StageReorderInput {
  stageId: string
  newOrder: number
}
