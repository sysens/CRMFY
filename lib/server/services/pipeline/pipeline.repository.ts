import { prisma } from "@/lib/server/db"
import {
  PipelineFilters,
  PipelineCreateInput,
  PipelineStageCreateInput,
  PipelineUpdateMutationData,
  StageCreateInput,
} from "./pipeline.types"

const INTERNAL_PIPELINE_NAME_PREFIX = "__crmfy_"

export async function findPipelines(filters: PipelineFilters) {
  const { workspaceId, departmentId, orgUnitId, includeStages = true } = filters

  return prisma.pipeline.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      NOT: { name: { startsWith: INTERNAL_PIPELINE_NAME_PREFIX } },
      ...(orgUnitId === undefined ? {} : { orgUnitId }),
      ...(departmentId === undefined
        ? {}
        : departmentId
          ? { OR: [{ departmentId }, { departmentId: null }] }
          : { departmentId: null }),
    },
    include: includeStages ? { 
      stages: { 
        where: { deletedAt: null }, 
        orderBy: { order: "asc" } 
      },
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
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
      },
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
    } : undefined,
  })
}

export async function createPipeline(data: PipelineCreateInput) {
  return prisma.pipeline.create({
    data: {
      workspaceId: data.workspaceId,
      departmentId: data.departmentId,
      orgUnitId: data.orgUnitId,
      name: data.name,
      ...(data.entityType ? { entityType: data.entityType } : {}),
    },
    include: {
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
      stages: { where: { deletedAt: null }, orderBy: { order: "asc" } },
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
      departmentId: data.departmentId,
      orgUnitId: data.orgUnitId,
      name: data.name,
      ...(data.entityType ? { entityType: data.entityType } : {}),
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
    include: {
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
      stages: { orderBy: { order: "asc" } },
    },
  })
}

export async function updatePipeline(id: string, workspaceId: string, data: PipelineUpdateMutationData) {
  return prisma.pipeline.update({
    where: { id, workspaceId },
    data,
    include: {
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
      stages: { where: { deletedAt: null }, orderBy: { order: "asc" } },
    },
  })
}

export async function softDeletePipeline(id: string, workspaceId: string) {
  return prisma.pipeline.update({
    where: { id, workspaceId },
    data: { deletedAt: new Date() },
  })
}

/** Voronkadagi faol (o'chirilmagan) bitimlar soni */
export async function countActiveDealsInPipeline(id: string, workspaceId: string): Promise<number> {
  return prisma.deal.count({
    where: { workspaceId, pipelineId: id, deletedAt: null },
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

export async function departmentExists(workspaceId: string, departmentId: string): Promise<boolean> {
  const department = await prisma.department.findFirst({
    where: {
      id: departmentId,
      workspaceId,
    },
    select: { id: true },
  })

  return Boolean(department)
}

export async function orgUnitExists(workspaceId: string, orgUnitId: string): Promise<boolean> {
  const orgUnit = await prisma.orgUnit.findFirst({
    where: {
      id: orgUnitId,
      workspaceId,
      isActive: true,
    },
    select: { id: true },
  })

  return Boolean(orgUnit)
}

export async function getNextStageOrder(workspaceId: string, pipelineId: string): Promise<number> {
  const aggregate = await prisma.stage.aggregate({
    where: {
      pipelineId,
      workspaceId,
      deletedAt: null,
    },
    _max: { order: true },
  })

  return (aggregate._max.order ?? -1) + 1
}

export interface PipelineScopeLookup {
  departmentNames: Map<string, string>
  orgUnitNames: Map<string, string>
}

export async function buildScopeLookup(
  workspaceId: string,
  departmentIds: string[],
  orgUnitIds: string[]
): Promise<PipelineScopeLookup> {
  const [departments, orgUnits] = await Promise.all([
    departmentIds.length > 0
      ? prisma.department.findMany({
          where: { workspaceId, id: { in: departmentIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    orgUnitIds.length > 0
      ? prisma.orgUnit.findMany({
          where: { workspaceId, id: { in: orgUnitIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ])

  return {
    departmentNames: new Map(departments.map((d) => [d.id, d.name])),
    orgUnitNames: new Map(orgUnits.map((o) => [o.id, o.name])),
  }
}
