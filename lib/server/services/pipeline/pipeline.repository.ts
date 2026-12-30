import { AuditAction } from "@/lib/server/audit-logger"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { STAGE_ORDER_BY } from "@/lib/server/services/stage/stage.repository"
import {
  PipelineFilters,
  PipelineCreateInput,
  PipelineStageCreateInput,
  type PipelineEntityType,
  PipelineUpdateMutationData,
  StageCreateInput,
} from "./pipeline.types"

const INTERNAL_PIPELINE_NAME_PREFIX = "__crmfy_"

type DbClient = TransactionClient | typeof prisma

export async function findPipelines(filters: PipelineFilters, db: DbClient = prisma) {
  const { workspaceId, departmentId, orgUnitId } = filters

  return db.pipeline.findMany({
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
    include: {
      stages: {
        where: { deletedAt: null },
        orderBy: STAGE_ORDER_BY
      },
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
    },
    orderBy: { createdAt: "asc" },
  })
}

export async function findPipelineById(id: string, workspaceId: string, includeStages = true) {
  return prisma.pipeline.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: includeStages ? { 
      stages: { 
        where: { deletedAt: null }, 
        orderBy: STAGE_ORDER_BY 
      },
      department: { select: { id: true, name: true, branchId: true } },
      orgUnit: { select: { id: true, name: true, type: true, parentId: true } },
    } : undefined,
  })
}

/** Parallel so'rovlar standart voronkalarni ikki marta yaratmasin: tekshirish va yaratish bitta qulf ostida */
export async function withDefaultPipelinesLock<T>(
  workspaceId: string,
  callback: (tx: TransactionClient) => Promise<T>
): Promise<T> {
  const lockKey = `default-pipelines:${workspaceId}`
  return prisma.$transaction(async (tx: TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
    return callback(tx)
  })
}

/**
 * Bo'limning standart voronkasi avval bo'lganmi: hozir ham bor, o'chirilgan, boshqa bo'limga o'tkazilgan
 * yoki savatdan butunlay tozalangan (bunda faqat audit yozuvi qoladi). Nomi o'zgartirilgan bo'lsa,
 * bosqichlaridagi `pipelineName` yoki audit yozuvidagi eski nom bo'yicha taniladi.
 */
export async function wasDefaultPipelineCreated(
  input: {
    workspaceId: string
    orgUnitId: string
    departmentId: string | null
    name: string
    entityType: PipelineEntityType
  },
  db: DbClient
): Promise<boolean> {
  const { workspaceId, orgUnitId, departmentId, name, entityType } = input
  const pipeline = await db.pipeline.findFirst({
    where: {
      workspaceId,
      OR: [
        { orgUnitId },
        ...(departmentId ? [{ departmentId }] : []),
        { name, entityType },
        { stages: { some: { pipelineName: name } } },
      ],
    },
    select: { id: true },
  })
  if (pipeline) return true

  const auditEntry = await db.auditLog.findFirst({
    where: {
      workspaceId,
      entityType: "pipeline",
      OR: [
        { action: AuditAction.DELETE, payload: { path: ["name"], equals: name } },
        { action: AuditAction.UPDATE, payload: { path: ["old", "name"], equals: name } },
      ],
    },
    select: { id: true },
  })
  return Boolean(auditEntry)
}

export async function createPipelineWithStages(
  data: PipelineCreateInput,
  stages: PipelineStageCreateInput[],
  db: DbClient = prisma
) {
  const DEFAULT_COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"]

  return db.pipeline.create({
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
      stages: { orderBy: STAGE_ORDER_BY },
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
      stages: { where: { deletedAt: null }, orderBy: STAGE_ORDER_BY },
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

/** Statusi shu voronkaning bosqich ID'si bo'lgan (o'chirilmagan) lidlar soni */
export async function countLeadsInStages(workspaceId: string, stageIds: string[]): Promise<number> {
  return prisma.lead.count({
    where: { workspaceId, deletedAt: null, status: { in: stageIds } },
  })
}

export async function findStagesByPipelineId(pipelineId: string, workspaceId: string) {
  return prisma.stage.findMany({
    where: { pipelineId, workspaceId, deletedAt: null },
    orderBy: STAGE_ORDER_BY,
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
