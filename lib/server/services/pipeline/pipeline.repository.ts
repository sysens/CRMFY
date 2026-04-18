import { prisma } from "@/lib/server/db"
import {
  PipelineFilters,
  PipelineCreateInput,
  PipelineStageCreateInput,
  PipelineUpdateMutationData,
  StageCreateInput,
} from "./pipeline.types"

const LEAD_STAGE_PIPELINE_NAME = "__crmfy_lead_pipeline__"

export async function findPipelines(filters: PipelineFilters) {
  const { workspaceId, includeStages = true } = filters

  return prisma.pipeline.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      name: { not: LEAD_STAGE_PIPELINE_NAME },
    },
    include: includeStages ? { 
      stages: { 
        where: { deletedAt: null }, 
        orderBy: { order: "asc" } 
      } 
    } : undefined,
    orderBy: { createdAt: "asc" },
  })
}

export async function findPipelineById(id: string, workspaceId: string, includeStages = true) {
  return prisma.pipeline.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: includeStages ? { 
      stages: { 
        where: { deletedAt: null }, 
        orderBy: { order: "asc" } 
      } 
    } : undefined,
  })
}

export async function createPipeline(data: PipelineCreateInput) {
  return prisma.pipeline.create({
    data: {
      workspaceId: data.workspaceId,
      name: data.name,
    },
  })
}

export async function createPipelineWithStages(
  data: PipelineCreateInput, 
  stages: PipelineStageCreateInput[]
) {
  const DEFAULT_COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"]
  
  return prisma.pipeline.create({
    data: {
      workspaceId: data.workspaceId,
      name: data.name,
      stages: {
        create: stages.map((s, i) => ({
          name: s.name,
          color: s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
          order: s.order ?? i + 1,
          stageType: s.stageType,
          maxInactiveDays: s.maxInactiveDays ?? 3,
          creatorId: s.creatorId,
          creatorName: s.creatorName,
          workspaceName: s.workspaceName,
          pipelineName: s.pipelineName,
        })),
      },
    },
    include: { stages: { orderBy: { order: "asc" } } },
  })
}

export async function updatePipeline(id: string, workspaceId: string, data: PipelineUpdateMutationData) {
  return prisma.pipeline.update({
    where: { id, workspaceId },
    data,
  })
}

export async function softDeletePipeline(id: string, workspaceId: string) {
  return prisma.pipeline.update({
    where: { id, workspaceId },
    data: { deletedAt: new Date() },
  })
}

export async function findStagesByPipelineId(pipelineId: string, workspaceId: string) {
  return prisma.stage.findMany({
    where: { pipelineId, workspaceId, deletedAt: null },
    orderBy: { order: "asc" },
  })
}

export async function createStage(data: StageCreateInput) {
  const DEFAULT_COLOR = "#3B82F6"
  
  return prisma.stage.create({
    data: {
      workspaceId: data.workspaceId,
      pipelineId: data.pipelineId,
      name: data.name,
      color: data.color || DEFAULT_COLOR,
      order: data.order,
      stageType: data.stageType,
      maxInactiveDays: data.maxInactiveDays ?? 3,
      creatorId: data.creatorId,
      creatorName: data.creatorName,
      workspaceName: data.workspaceName,
      pipelineName: data.pipelineName,
    },
  })
}

export async function createManyStages(stages: StageCreateInput[]) {
  const DEFAULT_COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"]
  
  const stagesWithColors = stages.map((s, i) => ({
    ...s,
    color: s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
    maxInactiveDays: s.maxInactiveDays ?? 3,
  }))
  
  return prisma.stage.createMany({ data: stagesWithColors })
}
