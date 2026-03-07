import { StageType } from "@prisma/client"

import { prisma } from "@/lib/server/db"

export const LEAD_STAGE_PIPELINE_NAME = "__crmfy_lead_pipeline__"

export interface LeadStageItem {
  id: string
  name: string
  color: string
  order: number
  isCustom: boolean
}

const DEFAULT_LEAD_STAGES: ReadonlyArray<Omit<LeadStageItem, "isCustom">> = [
  { id: "NEW", name: "Yangi", color: "#3b82f6", order: 1 },
  { id: "CONTACTED", name: "Bog'lanildi", color: "#f59e0b", order: 2 },
  { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6", order: 3 },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444", order: 4 },
]

const LEGACY_LEAD_STAGE_ALIASES: Readonly<Record<string, string>> = {
  QUALIFIED: "CONVERTED",
  UNQUALIFIED: "JUNK",
}

export function getDefaultLeadStages(): LeadStageItem[] {
  return DEFAULT_LEAD_STAGES.map((stage) => ({ ...stage, isCustom: false }))
}

export function normalizeLeadStageId(stageId?: string | null): string | null {
  if (!stageId) return null
  const normalized = stageId.trim()
  if (!normalized) return null
  return LEGACY_LEAD_STAGE_ALIASES[normalized] ?? normalized
}

export function getLeadStageFilterIds(stageId?: string | null): string[] {
  const normalized = normalizeLeadStageId(stageId)
  if (!normalized) return []

  const filterIds = new Set<string>([normalized])
  for (const [legacyId, mappedId] of Object.entries(LEGACY_LEAD_STAGE_ALIASES)) {
    if (mappedId === normalized) {
      filterIds.add(legacyId)
    }
  }

  return Array.from(filterIds)
}

async function ensureLeadStagePipeline(workspaceId: string) {
  const existing = await prisma.pipeline.findFirst({
    where: {
      workspaceId,
      name: LEAD_STAGE_PIPELINE_NAME,
      deletedAt: null,
    },
    select: { id: true },
  })

  if (existing) return existing.id

  const created = await prisma.pipeline.create({
    data: {
      workspaceId,
      name: LEAD_STAGE_PIPELINE_NAME,
    },
    select: { id: true },
  })

  return created.id
}

export async function listLeadStages(workspaceId: string): Promise<LeadStageItem[]> {
  const pipeline = await prisma.pipeline.findFirst({
    where: {
      workspaceId,
      name: LEAD_STAGE_PIPELINE_NAME,
      deletedAt: null,
    },
    select: { id: true },
  })

  const customStages = pipeline
    ? await prisma.stage.findMany({
        where: {
          workspaceId,
          pipelineId: pipeline.id,
          deletedAt: null,
        },
        select: {
          id: true,
          name: true,
          color: true,
          order: true,
        },
        orderBy: { order: "asc" },
      })
    : []

  const mappedCustomStages: LeadStageItem[] = customStages.map((stage, index) => ({
    id: stage.id,
    name: stage.name,
    color: stage.color,
    order: stage.order ?? 100 + index,
    isCustom: true,
  }))

  return [...getDefaultLeadStages(), ...mappedCustomStages]
}

export async function isValidLeadStage(workspaceId: string, stageId: string): Promise<boolean> {
  const normalized = normalizeLeadStageId(stageId)
  if (!normalized) return false

  if (DEFAULT_LEAD_STAGES.some((stage) => stage.id === normalized)) {
    return true
  }

  const customStage = await prisma.stage.findFirst({
    where: {
      id: normalized,
      workspaceId,
      deletedAt: null,
      pipeline: {
        name: LEAD_STAGE_PIPELINE_NAME,
        deletedAt: null,
      },
    },
    select: { id: true },
  })

  return Boolean(customStage)
}

export async function createLeadStage(params: {
  workspaceId: string
  creatorId: string
  name: string
  color?: string
}): Promise<LeadStageItem> {
  const name = params.name.trim()
  if (!name) {
    throw new Error("Bosqich nomi bo'sh bo'lmasligi kerak")
  }

  const pipelineId = await ensureLeadStagePipeline(params.workspaceId)

  const duplicate = await prisma.stage.findFirst({
    where: {
      workspaceId: params.workspaceId,
      pipelineId,
      deletedAt: null,
      name: {
        equals: name,
        mode: "insensitive",
      },
    },
    select: { id: true },
  })

  if (duplicate) {
    throw new Error("Bu nomdagi bosqich allaqachon mavjud")
  }

  const maxOrder = await prisma.stage.aggregate({
    where: {
      workspaceId: params.workspaceId,
      pipelineId,
      deletedAt: null,
    },
    _max: { order: true },
  })

  const created = await prisma.stage.create({
    data: {
      workspaceId: params.workspaceId,
      pipelineId,
      creatorId: params.creatorId,
      name,
      color: params.color ?? "#0ea5e9",
      order: (maxOrder._max.order ?? 99) + 1,
      stageType: StageType.normal,
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
    },
  })

  return {
    id: created.id,
    name: created.name,
    color: created.color,
    order: created.order,
    isCustom: true,
  }
}

export async function updateLeadStage(params: {
  workspaceId: string
  stageId: string
  name: string
  color?: string
}): Promise<LeadStageItem> {
  const name = params.name.trim()
  if (!name) {
    throw new Error("lead_stage_name_required")
  }

  const existingStage = await prisma.stage.findFirst({
    where: {
      id: params.stageId,
      workspaceId: params.workspaceId,
      deletedAt: null,
      pipeline: {
        name: LEAD_STAGE_PIPELINE_NAME,
        deletedAt: null,
      },
    },
    select: {
      id: true,
      color: true,
      order: true,
    },
  })

  if (!existingStage) {
    if (DEFAULT_LEAD_STAGES.some((stage) => stage.id === params.stageId)) {
      throw new Error("lead_stage_default_locked")
    }
    throw new Error("lead_stage_not_found")
  }

  const duplicate = await prisma.stage.findFirst({
    where: {
      workspaceId: params.workspaceId,
      id: { not: params.stageId },
      deletedAt: null,
      pipeline: {
        name: LEAD_STAGE_PIPELINE_NAME,
        deletedAt: null,
      },
      name: {
        equals: name,
        mode: "insensitive",
      },
    },
    select: { id: true },
  })

  if (duplicate) {
    throw new Error("lead_stage_duplicate")
  }

  const updated = await prisma.stage.update({
    where: { id: params.stageId },
    data: {
      name,
      color: params.color ?? existingStage.color,
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
    },
  })

  return {
    ...updated,
    isCustom: true,
  }
}

export async function deleteLeadStage(params: {
  workspaceId: string
  stageId: string
}): Promise<{ deletedStageId: string; fallbackStageId: string; movedLeadsCount: number }> {
  const existingStage = await prisma.stage.findFirst({
    where: {
      id: params.stageId,
      workspaceId: params.workspaceId,
      deletedAt: null,
      pipeline: {
        name: LEAD_STAGE_PIPELINE_NAME,
        deletedAt: null,
      },
    },
    select: { id: true },
  })

  if (!existingStage) {
    if (DEFAULT_LEAD_STAGES.some((stage) => stage.id === params.stageId)) {
      throw new Error("lead_stage_default_locked")
    }
    throw new Error("lead_stage_not_found")
  }

  const fallbackStageId = DEFAULT_LEAD_STAGES[0]?.id ?? "NEW"
  const now = new Date()

  const result = await prisma.$transaction(async (tx) => {
    const moved = await tx.lead.updateMany({
      where: {
        workspaceId: params.workspaceId,
        deletedAt: null,
        status: params.stageId,
      },
      data: {
        status: fallbackStageId,
        updatedAt: now,
      },
    })

    await tx.stage.update({
      where: { id: params.stageId },
      data: {
        deletedAt: now,
      },
    })

    return moved.count
  })

  return {
    deletedStageId: params.stageId,
    fallbackStageId,
    movedLeadsCount: result,
  }
}

export function getLeadStageErrorMessage(error: Error): string {
  switch (error.message) {
    case "lead_stage_name_required":
      return "Bosqich nomi bo'sh bo'lmasligi kerak"
    case "lead_stage_duplicate":
      return "Bu nomdagi bosqich allaqachon mavjud"
    case "lead_stage_default_locked":
      return "Standart bosqichlarni o'chirib yoki tahrirlab bo'lmaydi"
    case "lead_stage_not_found":
      return "Bosqich topilmadi"
    default:
      return "Bosqich bilan ishlashda xatolik yuz berdi"
  }
}
