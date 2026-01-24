import { Pipeline, Stage } from "@prisma/client"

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

export interface PipelineWithStages extends Pipeline {
  stages: Stage[]
}

export interface StageCreateInput {
  workspaceId: string
  pipelineId: string
  name: string
  color?: string
  order: number
  creatorId: string
  creatorName: string | null
  workspaceName: string
  pipelineName: string
}
