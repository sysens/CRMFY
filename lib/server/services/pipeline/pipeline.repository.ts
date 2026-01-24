import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { PipelineFilters, PipelineCreateInput, StageCreateInput } from "./pipeline.types"

export async function findPipelines(filters: PipelineFilters) {
  const { workspaceId, includeStages = true } = filters

  return prisma.pipeline.findMany({
    where: { workspaceId, deletedAt: null },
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
  stages: Omit<StageCreateInput, "workspaceId" | "pipelineId">[]
) {
  return prisma.pipeline.create({
    data: {
      workspaceId: data.workspaceId,
      name: data.name,
      stages: {
        create: stages.map((s, i) => ({
          ...s,
          workspaceId: data.workspaceId,
          order: s.order ?? i + 1,
        })),
      },
    },
    include: { stages: { orderBy: { order: "asc" } } },
  })
}

export async function updatePipeline(id: string, workspaceId: string, data: Prisma.PipelineUpdateInput) {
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
  return prisma.stage.create({
    data: {
      workspaceId: data.workspaceId,
      pipelineId: data.pipelineId,
      name: data.name,
      color: data.color,
      order: data.order,
      creatorId: data.creatorId,
      creatorName: data.creatorName,
      workspaceName: data.workspaceName,
      pipelineName: data.pipelineName,
    },
  })
}

export async function createManyStages(stages: StageCreateInput[]) {
  return prisma.stage.createMany({ data: stages })
}
