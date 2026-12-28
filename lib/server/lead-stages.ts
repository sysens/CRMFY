import { StageType } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"

export interface LeadStageItem {
  id: string
  name: string
  color: string
  order: number
  isCustom: boolean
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

interface LeadStageValidationOptions {
  pipelineId?: string | null
}

const DEFAULT_LEAD_STAGES: ReadonlyArray<Omit<LeadStageItem, "isCustom">> = [
  // Centralized inbox routing mode'da messenger'dan kelgan barcha lidlar shu yerga tushadi.
  // Per-user mode'da UI'da ko'rsatilmaydi, chunki lidlar to'g'ridan-to'g'ri xodim stage'lariga tushadi.
  { id: "UNASSIGNED", name: "Saralanmaganlar", color: "#94a3b8", order: 0 },
  { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1 },
  { id: "CONTACTED", name: "Aloqa qilindi", color: "#f59e0b", order: 2 },
  { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6", order: 3 },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444", order: 4 },
]
export const ADMIN_ONLY_LEAD_STAGE_IDS = new Set<string>(["UNASSIGNED"])
const DEFAULT_LEAD_STAGE_IDS = new Set(DEFAULT_LEAD_STAGES.map((stage) => stage.id))
const LEAD_STAGE_DB_ID_PREFIX = "__lead_stage__"
const CENTRALIZED_INBOX_ROUTING_MODE = "centralized"

const LEGACY_LEAD_STAGE_ALIASES: Readonly<Record<string, string>> = {
  QUALIFIED: "CONVERTED",
  UNQUALIFIED: "JUNK",
}

export function getDefaultLeadStages(options: { includeUnassigned?: boolean } = {}): LeadStageItem[] {
  const includeUnassigned = options.includeUnassigned ?? true
  return DEFAULT_LEAD_STAGES
    .filter((stage) => includeUnassigned || stage.id !== "UNASSIGNED")
    .map((stage) => ({ ...stage, isCustom: false }))
}

function getDefaultLeadStage(stageId: string): LeadStageItem | null {
  const stage = DEFAULT_LEAD_STAGES.find((item) => item.id === stageId)
  return stage ? { ...stage, isCustom: false } : null
}

export function isDefaultLeadStageId(stageId: string): boolean {
  return DEFAULT_LEAD_STAGE_IDS.has(normalizeLeadStageId(stageId) ?? "")
}

function buildLeadStageDbId(workspaceId: string, stageId: string): string {
  return `${LEAD_STAGE_DB_ID_PREFIX}:${workspaceId}:${stageId}`
}

export function getLeadStageCandidateIds(workspaceId: string, stageId: string): readonly string[] {
  return [stageId, buildLeadStageDbId(workspaceId, stageId)]
}

function isDefaultLeadStageRowId(workspaceId: string, rowId: string, stageId: string): boolean {
  return getLeadStageCandidateIds(workspaceId, stageId).includes(rowId)
}

function resolveLeadStagePipelineId(pipelineId?: string | null): string {
  const resolvedPipelineId = pipelineId?.trim()
  if (!resolvedPipelineId) {
    throw new Error("lead_stage_pipeline_required")
  }
  return resolvedPipelineId
}

const LEADS_PIPELINE_ENTITY_TYPE = "leads"

async function assertLeadStagePipeline(
  workspaceId: string,
  pipelineId: string,
  options: { requireLeadsType?: boolean } = {}
): Promise<void> {
  const pipeline = await prisma.pipeline.findFirst({
    where: {
      id: pipelineId,
      workspaceId,
      deletedAt: null,
    },
    select: { id: true, entityType: true },
  })

  if (!pipeline) {
    throw new Error("lead_stage_pipeline_not_found")
  }
  // Lid bosqichlari API'si bitim voronkalari bosqichlarini tahrirlay/o'chira olmasligi kerak
  if (options.requireLeadsType && pipeline.entityType !== LEADS_PIPELINE_ENTITY_TYPE) {
    throw new Error("lead_stage_pipeline_not_leads")
  }
}

/**
 * Virtual (DB'da hali yo'q) standart lid bosqichini tahrirlashdan oldin materializatsiya qiladi.
 * Voronkada umuman bosqich bo'lmasa — barcha standart bosqichlar birga yaratiladi, aks holda
 * bittasi yaratilgach qolgan virtual ustunlar board'dan yo'qolib qolardi.
 */
async function materializeDefaultLeadStagesForUpdate(
  workspaceId: string,
  pipelineId: string,
  targetStageId: string
): Promise<void> {
  const existingStagesCount = await prisma.stage.count({
    where: { workspaceId, pipelineId, deletedAt: null },
  })
  const stageIdsToMaterialize =
    existingStagesCount === 0
      ? DEFAULT_LEAD_STAGES.map((stage) => stage.id).filter(
          (stageId) => stageId !== "UNASSIGNED" || stageId === targetStageId
        )
      : [targetStageId]

  for (const stageId of stageIdsToMaterialize) {
    // Standart bosqich qatori workspace bo'yicha yagona — boshqa voronkadagisini "o'g'irlamaymiz"
    const existingRow = await prisma.stage.findFirst({
      where: { workspaceId, id: { in: [...getLeadStageCandidateIds(workspaceId, stageId)] } },
      select: { id: true, pipelineId: true },
    })
    if (existingRow && existingRow.pipelineId !== pipelineId) {
      if (stageId === targetStageId) {
        throw new Error("lead_stage_default_in_other_pipeline")
      }
      continue
    }
    await ensureDefaultLeadStageForPipeline({ workspaceId, pipelineId, stageId })
  }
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

export function getWorkspaceLeadStageFilterIds(workspaceId: string, stageId?: string | null): string[] {
  const normalized = normalizeLeadStageId(stageId)
  if (!normalized) return []

  const filterIds = new Set<string>(getLeadStageFilterIds(normalized))
  if (DEFAULT_LEAD_STAGE_IDS.has(normalized)) {
    for (const candidateId of getLeadStageCandidateIds(workspaceId, normalized)) {
      filterIds.add(candidateId)
    }
  }

  return Array.from(filterIds)
}

export function getLeadStageStorageIds(workspaceId: string, stageId?: string | null): string[] {
  const normalized = normalizeLeadStageId(stageId)
  if (!normalized) return []

  if (!DEFAULT_LEAD_STAGE_IDS.has(normalized)) {
    return [normalized]
  }

  return [...getLeadStageCandidateIds(workspaceId, normalized)]
}

export async function ensureDefaultLeadStageForPipeline(params: {
  workspaceId: string
  pipelineId: string
  stageId: string
  creatorId?: string | null
}): Promise<string> {
  const normalizedStageId = normalizeLeadStageId(params.stageId)
  if (!normalizedStageId || !DEFAULT_LEAD_STAGE_IDS.has(normalizedStageId)) {
    return params.stageId
  }

  await assertLeadStagePipeline(params.workspaceId, params.pipelineId)

  const existingStage = await prisma.stage.findFirst({
    where: {
      workspaceId: params.workspaceId,
      pipelineId: params.pipelineId,
      deletedAt: null,
      id: { in: [...getLeadStageCandidateIds(params.workspaceId, normalizedStageId)] },
    },
    select: { id: true },
  })

  if (existingStage) {
    return existingStage.id
  }

  const defaultStage = getDefaultLeadStage(normalizedStageId)
  if (!defaultStage) {
    return params.stageId
  }

  const storageId = buildLeadStageDbId(params.workspaceId, normalizedStageId)
  const materializedStage = await prisma.stage.upsert({
    where: { id: storageId },
    create: {
      id: storageId,
      workspaceId: params.workspaceId,
      pipelineId: params.pipelineId,
      creatorId: params.creatorId ?? null,
      name: defaultStage.name,
      color: defaultStage.color,
      order: defaultStage.order,
      stageType: StageType.normal,
    },
    update: {
      pipelineId: params.pipelineId,
      name: defaultStage.name,
      color: defaultStage.color,
      order: defaultStage.order,
      stageType: StageType.normal,
      deletedAt: null,
    },
    select: { id: true },
  })

  return materializedStage.id
}

async function shouldIncludeUnassignedLeadStage(workspaceId: string): Promise<boolean> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { inboxRoutingMode: true },
  })

  return workspace?.inboxRoutingMode === CENTRALIZED_INBOX_ROUTING_MODE
}

export async function listLeadStages(workspaceId: string, overridePipelineId?: string | null): Promise<LeadStageItem[]> {
  const includeUnassigned = await shouldIncludeUnassignedLeadStage(workspaceId)
  const pipelineId = overridePipelineId?.trim()
  if (!pipelineId) {
    return getDefaultLeadStages({ includeUnassigned })
  }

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

  if (stages.length === 0) {
    return getDefaultLeadStages({ includeUnassigned })
  }

  const items: LeadStageItem[] = []
  const includedDefaultStageIds = new Set<string>()

  for (const [index, stage] of stages.entries()) {
    const normalizedId = normalizeLeadStageId(stage.id)
    if (normalizedId && DEFAULT_LEAD_STAGE_IDS.has(normalizedId)) {
      if (normalizedId === "UNASSIGNED" && !includeUnassigned) {
        continue
      }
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

  if (includeUnassigned && !includedDefaultStageIds.has("UNASSIGNED")) {
    const unassignedStage = getDefaultLeadStage("UNASSIGNED")
    if (unassignedStage) {
      items.unshift(unassignedStage)
    }
  }

  return items
}

export async function isValidLeadStage(
  workspaceId: string,
  stageId: string,
  options: LeadStageValidationOptions = {}
): Promise<boolean> {
  const normalized = normalizeLeadStageId(stageId)
  if (!normalized) return false

  if (DEFAULT_LEAD_STAGES.some((stage) => stage.id === normalized)) {
    return true
  }

  const scopedPipelineId = options.pipelineId?.trim() || null
  if (!scopedPipelineId) {
    return false
  }

  const customStage = await prisma.stage.findFirst({
    where: {
      id: normalized,
      workspaceId,
      deletedAt: null,
      pipelineId: scopedPipelineId,
      pipeline: {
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
    throw new Error("lead_stage_name_required")
  }

  const pipelineId = resolveLeadStagePipelineId(params.pipelineId)
  await assertLeadStagePipeline(params.workspaceId, pipelineId, { requireLeadsType: true })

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
  pipelineId?: string | null
}): Promise<LeadStageItem> {
  const name = params.name.trim()
  if (!name) {
    throw new Error("lead_stage_name_required")
  }

  const pipelineId = resolveLeadStagePipelineId(params.pipelineId)
  await assertLeadStagePipeline(params.workspaceId, pipelineId, { requireLeadsType: true })

  const normalizedStageId = normalizeLeadStageId(params.stageId)
  const isDefaultStage = Boolean(normalizedStageId && DEFAULT_LEAD_STAGE_IDS.has(normalizedStageId))
  if (isDefaultStage && normalizedStageId) {
    await materializeDefaultLeadStagesForUpdate(params.workspaceId, pipelineId, normalizedStageId)
  }
  const stageIdCandidates =
    isDefaultStage && normalizedStageId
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
    where: { id: existingStage.id, workspaceId: params.workspaceId },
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
  pipelineId?: string | null
}): Promise<{ deletedStageId: string; fallbackStageId: string; movedLeadsCount: number }> {
  if (isDefaultLeadStageId(params.stageId)) {
    throw new Error("lead_stage_default_locked")
  }

  const pipelineId = resolveLeadStagePipelineId(params.pipelineId)
  await assertLeadStagePipeline(params.workspaceId, pipelineId, { requireLeadsType: true })

  const existingStage = await prisma.stage.findFirst({
    where: {
      id: params.stageId,
      workspaceId: params.workspaceId,
      pipelineId,
      deletedAt: null,
    },
    select: { id: true },
  })

  if (!existingStage) {
    throw new Error("lead_stage_not_found")
  }

  // Bosqichda faol bitimlar bo'lsa o'chirishni bloklaymiz (aks holda ular yetim qolardi)
  const activeDealsCount = await prisma.deal.count({
    where: { workspaceId: params.workspaceId, stageId: existingStage.id, deletedAt: null },
  })
  if (activeDealsCount > 0) {
    throw new Error("lead_stage_has_deals")
  }

  const fallbackStage = await prisma.stage.findFirst({
    where: {
      workspaceId: params.workspaceId,
      pipelineId,
      deletedAt: null,
      id: { not: existingStage.id },
    },
    orderBy: { order: "asc" },
    select: { id: true },
  })

  const fallbackStageId = fallbackStage?.id ?? DEFAULT_LEAD_STAGES[0]?.id ?? "NEW"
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
        statusChangedAt: now,
        updatedAt: now,
      },
    })

    await tx.stage.update({
      where: { id: existingStage.id, workspaceId: params.workspaceId },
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
    case "lead_stage_pipeline_required":
      return "Bosqich uchun voronka tanlanmagan"
    case "lead_stage_pipeline_not_found":
      return "Voronka topilmadi"
    case "lead_stage_default_locked":
      return "Standart bosqichlarni o'chirib bo'lmaydi"
    case "lead_stage_not_found":
      return "Bosqich topilmadi"
    case "lead_stage_pipeline_not_leads":
      return "Bu voronka lidlar uchun emas — bosqichlarni bitimlar bo'limidan boshqaring"
    case "lead_stage_has_deals":
      return "Bu bosqichda faol bitimlar bor. Avval ularni boshqa bosqichga o'tkazing"
    case "lead_stage_default_in_other_pipeline":
      return "Bu standart bosqich boshqa voronkaga biriktirilgan"
    default:
      return "Bosqich bilan ishlashda xatolik yuz berdi"
  }
}
