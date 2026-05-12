import { StageType } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"

export const LEAD_STAGE_PIPELINE_NAME = "__crmfy_lead_pipeline__"

export interface LeadStageItem {
  id: string
  name: string
  color: string
  order: number
  isCustom: boolean
}

interface ExistingLeadStageIdRow {
  id: string
}

interface LeadStageSummaryRow {
  id: string
  name: string
  color: string
  order: number | null
  stageType: StageType
}

interface LeadStageColorOrderRow {
  id: string
  name: string
  color: string
  order: number | null
  stageType: StageType
}

const DEFAULT_LEAD_STAGES: ReadonlyArray<Omit<LeadStageItem, "isCustom">> = [
  // Centralized inbox routing mode'da messenger'dan kelgan barcha lidlar shu yerga tushadi.
  // Per-user mode'da ham qoladi (foydalanilmaydi) — schema bir xil bo'lsin.
  { id: "UNASSIGNED", name: "Saralanmaganlar", color: "#94a3b8", order: 0 },
  { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1 },
  { id: "CONTACTED", name: "Aloqa qilindi", color: "#f59e0b", order: 2 },
  { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6", order: 3 },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444", order: 4 },
]
export const ADMIN_ONLY_LEAD_STAGE_IDS = new Set<string>(["UNASSIGNED"])
const DEFAULT_LEAD_STAGE_IDS = new Set(DEFAULT_LEAD_STAGES.map((stage) => stage.id))
const LEAD_STAGE_DB_ID_PREFIX = "__lead_stage__"

const LEGACY_LEAD_STAGE_ALIASES: Readonly<Record<string, string>> = {
  QUALIFIED: "CONVERTED",
  UNQUALIFIED: "JUNK",
}

export function getDefaultLeadStages(): LeadStageItem[] {
  return DEFAULT_LEAD_STAGES.map((stage) => ({ ...stage, isCustom: false }))
}

function isDefaultLeadStageId(stageId: string): boolean {
  return DEFAULT_LEAD_STAGE_IDS.has(normalizeLeadStageId(stageId) ?? "")
}

function buildLeadStageDbId(workspaceId: string, stageId: string): string {
  return `${LEAD_STAGE_DB_ID_PREFIX}:${workspaceId}:${stageId}`
}

function getLeadStageCandidateIds(workspaceId: string, stageId: string): readonly string[] {
  return [stageId, buildLeadStageDbId(workspaceId, stageId)]
}

function isDefaultLeadStageRowId(workspaceId: string, rowId: string, stageId: string): boolean {
  return getLeadStageCandidateIds(workspaceId, stageId).includes(rowId)
}

export function normalizeLeadStageId(stageId?: string | null): string | null {
  if (!stageId) return null
  const normalized = stageId.trim()
  if (!normalized) return null
  if (DEFAULT_LEAD_STAGE_IDS.has(normalized)) {
    return normalized
  }
  const prefixedMatch = normalized.match(/^__lead_stage__:[^:]+:(UNASSIGNED|NEW|CONTACTED|CONVERTED|JUNK)$/)
  if (prefixedMatch) {
    return prefixedMatch[1]
  }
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

  if (existing) {
    await ensureDefaultLeadStages(workspaceId, existing.id)
    return existing.id
  }

  const created = await prisma.pipeline.create({
    data: {
      workspaceId,
      name: LEAD_STAGE_PIPELINE_NAME,
    },
    select: { id: true },
  })

  await ensureDefaultLeadStages(workspaceId, created.id)
  return created.id
}

async function ensureDefaultLeadStages(workspaceId: string, pipelineId: string): Promise<void> {
  const existingStages = (await prisma.stage.findMany({
    where: {
      workspaceId,
      pipelineId,
      id: {
        in: DEFAULT_LEAD_STAGES.flatMap((stage) => [
          ...getLeadStageCandidateIds(workspaceId, stage.id),
        ]),
      },
    },
    select: { id: true },
  })) as ExistingLeadStageIdRow[]

  const existingIds = new Set(existingStages.map((stage: ExistingLeadStageIdRow) => stage.id))
  for (const stage of DEFAULT_LEAD_STAGES) {
    const hasExistingStage = getLeadStageCandidateIds(workspaceId, stage.id).some((id) => existingIds.has(id))
    if (hasExistingStage) {
      continue
    }

    await prisma.stage.upsert({
      where: { id: buildLeadStageDbId(workspaceId, stage.id) },
      update: {
        deletedAt: null,
      },
      create: {
        id: buildLeadStageDbId(workspaceId, stage.id),
        workspaceId,
        pipelineId,
        name: stage.name,
        color: stage.color,
        order: stage.order,
        stageType: StageType.normal,
      },
    })
  }
}

export async function listLeadStages(workspaceId: string, overridePipelineId?: string | null): Promise<LeadStageItem[]> {
  const pipelineId = overridePipelineId ?? await ensureLeadStagePipeline(workspaceId)
  const stages = (await prisma.stage.findMany({
    where: {
      workspaceId,
      pipelineId,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
      stageType: true,
    },
    orderBy: { order: "asc" },
  })) as LeadStageSummaryRow[]

  const items: LeadStageItem[] = []
  const includedDefaultStageIds = new Set<string>()

  for (const [index, stage] of stages.entries()) {
    const normalizedId = normalizeLeadStageId(stage.id)
    if (normalizedId && DEFAULT_LEAD_STAGE_IDS.has(normalizedId)) {
      if (includedDefaultStageIds.has(normalizedId)) {
        continue
      }
      includedDefaultStageIds.add(normalizedId)
      items.push({
        id: normalizedId,
        name: stage.name,
        color: stage.color,
        order: stage.order ?? 100 + index,
        isCustom: false,
      })
      continue
    }

    items.push({
      id: stage.id,
      name: stage.name,
      color: stage.color,
      order: stage.order ?? 100 + index,
      isCustom: true,
    })
  }

  return items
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
  order?: number
  pipelineId?: string | null
}): Promise<LeadStageItem> {
  const name = params.name.trim()
  if (!name) {
    throw new Error("Bosqich nomi bo'sh bo'lmasligi kerak")
  }

  const pipelineId = params.pipelineId ?? await ensureLeadStagePipeline(params.workspaceId)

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

  const created = (await prisma.stage.create({
    data: {
      workspaceId: params.workspaceId,
      pipelineId,
      creatorId: params.creatorId,
      name,
      color: params.color ?? "#FF7A3F",
      order: params.order ?? (maxOrder._max.order ?? 99) + 1,
      stageType: StageType.normal,
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
      stageType: true,
    },
  })) as LeadStageSummaryRow
  const createdOrder = created.order ?? (maxOrder._max.order ?? 99) + 1

  return {
    id: created.id,
    name: created.name,
    color: created.color,
    order: createdOrder,
    isCustom: true,
  }
}

export async function updateLeadStage(params: {
  workspaceId: string
  stageId: string
  name: string
  color?: string
  order?: number
}): Promise<LeadStageItem> {
  const name = params.name.trim()
  if (!name) {
    throw new Error("lead_stage_name_required")
  }
  const pipelineId = await ensureLeadStagePipeline(params.workspaceId)
  const normalizedStageId = normalizeLeadStageId(params.stageId)
  const stageIdCandidates =
    normalizedStageId && DEFAULT_LEAD_STAGE_IDS.has(normalizedStageId)
      ? getLeadStageCandidateIds(params.workspaceId, normalizedStageId)
      : [params.stageId]

  const existingStage = (await prisma.stage.findFirst({
    where: {
      id: { in: [...stageIdCandidates] },
      workspaceId: params.workspaceId,
      deletedAt: null,
      pipelineId,
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
      stageType: true,
    },
  })) as LeadStageColorOrderRow | null

  if (!existingStage) {
    throw new Error("lead_stage_not_found")
  }

  const duplicate = await prisma.stage.findFirst({
    where: {
      workspaceId: params.workspaceId,
      id: { not: existingStage.id },
      deletedAt: null,
      pipelineId,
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

  const updated = (await prisma.stage.update({
    where: { id: existingStage.id },
    data: {
      name,
      color: params.color ?? existingStage.color,
      order: params.order ?? existingStage.order ?? 100,
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
      stageType: true,
    },
  })) as LeadStageSummaryRow
  const updatedOrder = updated.order ?? existingStage.order ?? 100
  const responseId = normalizedStageId && isDefaultLeadStageRowId(params.workspaceId, updated.id, normalizedStageId)
    ? normalizedStageId
    : updated.id

  return {
    id: responseId,
    name: updated.name,
    color: updated.color,
    order: updatedOrder,
    isCustom: !isDefaultLeadStageId(responseId),
  }
}

export async function deleteLeadStage(params: {
  workspaceId: string
  stageId: string
}): Promise<{ deletedStageId: string; fallbackStageId: string; movedLeadsCount: number }> {
  if (isDefaultLeadStageId(params.stageId)) {
    throw new Error("lead_stage_default_locked")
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
    select: { id: true },
  })

  if (!existingStage) {
    throw new Error("lead_stage_not_found")
  }

  const fallbackStageId = DEFAULT_LEAD_STAGES[0]?.id ?? "NEW"
  const now = new Date()

  const result = await prisma.$transaction(async (tx: TransactionClient) => {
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
      return "Standart bosqichlarni o'chirib bo'lmaydi"
    case "lead_stage_not_found":
      return "Bosqich topilmadi"
    default:
      return "Bosqich bilan ishlashda xatolik yuz berdi"
  }
}
