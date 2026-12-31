import { StageType } from "@/lib/shared/prisma-enums"

import { invalidateCache } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { reorderStages } from "@/lib/server/services/stage/stage.repository"

export interface LeadStageItem {
  id: string
  name: string
  color: string
  order: number
  isCustom: boolean
  /** Lid bu bosqichga faqat konvertatsiya (bitim yaratish) orqali o'tadi */
  isConversion: boolean
  /** "Yo'qotildi" turidagi bosqich: keraksiz lidlar shu ustunda ko'rinadi */
  isLost: boolean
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

type DefaultLeadStage = Pick<LeadStageItem, "id" | "name" | "color" | "order"> & { stageType: StageType }

const DEFAULT_LEAD_STAGES: ReadonlyArray<DefaultLeadStage> = [
  // Centralized inbox routing mode'da messenger'dan kelgan barcha lidlar shu yerga tushadi.
  // Per-user mode'da UI'da ko'rsatilmaydi, chunki lidlar to'g'ridan-to'g'ri xodim stage'lariga tushadi.
  { id: "UNASSIGNED", name: "Saralanmaganlar", color: "#94a3b8", order: 0, stageType: StageType.normal },
  { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1, stageType: StageType.normal },
  { id: "CONTACTED", name: "Aloqa qilindi", color: "#f59e0b", order: 2, stageType: StageType.normal },
  { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6", order: 3, stageType: StageType.won },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444", order: 4, stageType: StageType.lost },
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
    .map(toDefaultLeadStageItem)
}

function toDefaultLeadStageItem({ stageType, ...stage }: DefaultLeadStage): LeadStageItem {
  return { ...stage, isCustom: false, ...leadStageTypeFlags(stageType) }
}

function leadStageTypeFlags(stageType: StageType): Pick<LeadStageItem, "isConversion" | "isLost"> {
  return { isConversion: stageType === StageType.won, isLost: stageType === StageType.lost }
}

/**
 * Bosqichsiz lid voronkasida board virtual standart ustunlarni ko'rsatadi. Birinchi haqiqiy qator
 * qo'shilgach ular yo'qoladi, shuning uchun avval standart bosqichlarni saqlaymiz (ID — oddiy cuid,
 * chunki semantik ID'li qator workspace'da yagona; NEW/CONTACTED/JUNK lidlar nomi bo'yicha joylashadi).
 */
export async function ensureLeadPipelineStages(
  workspaceId: string,
  pipelineId: string,
  creatorId: string
): Promise<void> {
  const stagesCount = await prisma.stage.count({ where: { workspaceId, pipelineId, deletedAt: null } })
  if (stagesCount > 0) return
  await prisma.stage.createMany({
    data: DEFAULT_LEAD_STAGES.filter((stage) => stage.id !== "UNASSIGNED").map(({ name, color, order, stageType }) => ({
      name,
      color,
      order,
      stageType,
      workspaceId,
      pipelineId,
      creatorId,
    })),
  })
  // Chaqiruvchi keyin xato bersa ham (masalan, takror nom) saqlangan ustunlar Sozlamalarda ko'rinsin
  await invalidatePipelinesCache(workspaceId)
}

function getDefaultLeadStage(stageId: string): LeadStageItem | null {
  const stage = DEFAULT_LEAD_STAGES.find((item) => item.id === stageId)
  return stage ? toDefaultLeadStageItem(stage) : null
}

/** Standart bosqich turi DB qatoridan emas, ma'nosidan olinadi (materializatsiya "normal" saqlaydi) */
function resolveLeadStageType(normalizedId: string, rowType: StageType): StageType {
  return DEFAULT_LEAD_STAGES.find((item) => item.id === normalizedId)?.stageType ?? rowType
}

/** Lid bilan ishlanadigan ochiq bosqich: kirish navbati ("Saralanmaganlar") va yopuvchi bosqichlar bunga kirmaydi */
export function isOpenLeadStage(stage: { id: string; stageType: StageType | null }): boolean {
  const id = normalizeLeadStageId(stage.id) ?? stage.id
  return id !== "UNASSIGNED" && resolveLeadStageType(id, stage.stageType ?? StageType.normal) === StageType.normal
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

/** Voronkalar ro'yxati (bosqichlari bilan) 30 daqiqa keshlanadi — Sozlamalar eskisini ko'rsatib turmasin */
function invalidatePipelinesCache(workspaceId: string): Promise<void> {
  return invalidateCache(`pipelines:${workspaceId}`)
}

/** Standart bosqich qatori workspace bo'yicha yagona — boshqa tirik voronkada turganini "o'g'irlamaymiz" */
async function isDefaultLeadStageInOtherPipeline(
  workspaceId: string,
  pipelineId: string,
  stageId: string
): Promise<boolean> {
  const row = await prisma.stage.findFirst({
    where: {
      workspaceId,
      id: { in: [...getLeadStageCandidateIds(workspaceId, stageId)] },
      deletedAt: null,
      pipelineId: { not: pipelineId },
      pipeline: { deletedAt: null },
    },
    select: { id: true },
  })
  return Boolean(row)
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

/**
 * Virtual (DB'da hali yo'q) standart lid bosqichini saqlaydi va qator ID'sini qaytaradi. Voronkada umuman
 * bosqich bo'lmasa — barcha standart bosqichlar birga yaratiladi, aks holda bittasi yaratilgach qolgan
 * virtual ustunlar board'dan yo'qolib qolardi.
 */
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

  if (await isDefaultLeadStageInOtherPipeline(params.workspaceId, params.pipelineId, normalizedStageId)) {
    throw new Error("lead_stage_default_in_other_pipeline")
  }

  const stagesCount = await prisma.stage.count({
    where: { workspaceId: params.workspaceId, pipelineId: params.pipelineId, deletedAt: null },
  })
  let targetRowId = params.stageId
  for (const stage of DEFAULT_LEAD_STAGES) {
    const isTarget = stage.id === normalizedStageId
    if (!isTarget && (stagesCount !== 0 || stage.id === "UNASSIGNED")) continue

    const fields = {
      pipelineId: params.pipelineId,
      name: stage.name,
      color: stage.color,
      order: stage.order,
    }
    const create = { ...fields, workspaceId: params.workspaceId, creatorId: params.creatorId ?? null }
    if (!isTarget && (await isDefaultLeadStageInOtherPipeline(params.workspaceId, params.pipelineId, stage.id))) {
      await prisma.stage.create({ data: { ...create, stageType: stage.stageType } })
      continue
    }
    const storageId = buildLeadStageDbId(params.workspaceId, stage.id)
    const row = await prisma.stage.upsert({
      where: { id: storageId },
      create: { ...create, id: storageId, stageType: StageType.normal },
      update: { ...fields, stageType: StageType.normal, deletedAt: null },
      select: { id: true },
    })
    if (isTarget) targetRowId = row.id
  }

  await invalidatePipelinesCache(params.workspaceId)
  return targetRowId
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
        ...leadStageTypeFlags(resolveLeadStageType(normalizedId, stage.stageType)),
      })
      continue
    }

    items.push({
      id: stage.id,
      name: stage.name,
      color: stage.color,
      order: stage.order ?? 100 + index,
      isCustom: true,
      ...leadStageTypeFlags(stage.stageType),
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

/** Standart CONVERTED yoki lid voronkasidagi "won" turidagi bosqichmi */
export async function isConversionLeadStage(workspaceId: string, stageId?: string | null): Promise<boolean> {
  const normalized = normalizeLeadStageId(stageId)
  if (!normalized) return false
  if (DEFAULT_LEAD_STAGE_IDS.has(normalized)) return normalized === "CONVERTED"

  const wonStage = await prisma.stage.findFirst({
    where: {
      id: normalized,
      workspaceId,
      stageType: StageType.won,
      pipeline: { entityType: LEADS_PIPELINE_ENTITY_TYPE },
    },
    select: { id: true },
  })
  return Boolean(wonStage)
}

/**
 * Bosqichni voronkadagi `position` o'rniga qo'yadi (1 dan; "Saralanmaganlar" birinchi turgan bo'lsa u 0) va qolganlarini
 * qayta raqamlaydi. O'rin berilmasa — yopuvchi (bitim/yo'qotildi) bosqichlardan oldinga.
 */
async function moveLeadStageToPosition(
  workspaceId: string,
  pipelineId: string,
  rowId: string,
  position?: number
): Promise<number> {
  const rows = (await prisma.stage.findMany({
    where: { workspaceId, pipelineId, deletedAt: null },
    orderBy: { order: "asc" },
    select: { id: true, stageType: true },
  })) as Pick<LeadStageSummaryRow, "id" | "stageType">[]
  const others = rows.filter((row) => row.id !== rowId)
  const firstOrder = normalizeLeadStageId(others[0]?.id) === "UNASSIGNED" ? 0 : 1
  const closingIndex = others.findIndex(
    (row) => resolveLeadStageType(normalizeLeadStageId(row.id) ?? row.id, row.stageType) !== StageType.normal
  )
  const index =
    position === undefined
      ? closingIndex === -1 ? others.length : closingIndex
      : Math.min(Math.max(position - firstOrder, 0), others.length)
  const orderedIds = others.map((row) => row.id)
  orderedIds.splice(index, 0, rowId)
  await reorderStages(
    workspaceId,
    pipelineId,
    orderedIds.map((id, orderedIndex) => ({ id, order: firstOrder + orderedIndex }))
  )
  return firstOrder + index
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
  await ensureLeadPipelineStages(params.workspaceId, pipelineId, params.creatorId)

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
    throw new Error("lead_stage_duplicate")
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
      order: (maxOrder._max.order ?? 99) + 1,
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
  const createdOrder = await moveLeadStageToPosition(params.workspaceId, pipelineId, created.id, params.order)
  await invalidatePipelinesCache(params.workspaceId)

  return {
    id: created.id,
    name: created.name,
    color: created.color,
    order: createdOrder,
    isCustom: true,
    ...leadStageTypeFlags(StageType.normal),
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
    await ensureDefaultLeadStageForPipeline({
      workspaceId: params.workspaceId,
      pipelineId,
      stageId: normalizedStageId,
    })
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
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
      stageType: true,
    },
  })) as LeadStageSummaryRow
  const updatedOrder =
    params.order === undefined
      ? updated.order ?? 100
      : await moveLeadStageToPosition(params.workspaceId, pipelineId, updated.id, params.order)
  await invalidatePipelinesCache(params.workspaceId)
  const responseId = normalizedStageId && isDefaultLeadStageRowId(params.workspaceId, updated.id, normalizedStageId)
    ? normalizedStageId
    : updated.id

  return {
    id: responseId,
    name: updated.name,
    color: updated.color,
    order: updatedOrder,
    isCustom: !isDefaultLeadStageId(responseId),
    ...leadStageTypeFlags(resolveLeadStageType(responseId, updated.stageType)),
  }
}

/** Board ustunlari tartibini bitta tranzaksiyada saqlaydi (`orderedIds` — board ko'rsatgan ustun ID'lari) */
export async function reorderLeadStages(params: {
  workspaceId: string
  creatorId: string
  pipelineId: string
  orderedIds: readonly string[]
}): Promise<void> {
  const { workspaceId, creatorId, pipelineId } = params
  await assertLeadStagePipeline(workspaceId, pipelineId, { requireLeadsType: true })

  const rowIds: string[] = []
  let hasUnassigned = false
  for (const stageId of params.orderedIds) {
    if (normalizeLeadStageId(stageId) === "UNASSIGNED") {
      // Qatori boshqa voronkada bo'lsa bu yerda u doim birinchi turadigan virtual ustun
      if (await isDefaultLeadStageInOtherPipeline(workspaceId, pipelineId, "UNASSIGNED")) continue
      hasUnassigned = true
    }
    rowIds.push(await ensureDefaultLeadStageForPipeline({ workspaceId, pipelineId, stageId, creatorId }))
  }

  const existingCount = await prisma.stage.count({
    where: { workspaceId, pipelineId, deletedAt: null, id: { in: rowIds } },
  })
  if (existingCount !== rowIds.length) {
    throw new Error("lead_stage_not_found")
  }

  // Ko'rsatilmagan "Saralanmaganlar" 0-o'rinda qoladi
  const firstOrder = hasUnassigned ? 0 : 1
  await reorderStages(
    workspaceId,
    pipelineId,
    rowIds.map((id, index) => ({ id, order: firstOrder + index }))
  )
  await invalidatePipelinesCache(workspaceId)
}

/**
 * O'chirilgan bosqichdagi lidlar ko'rinadigan va ma'nosi buzilmaydigan ustunga o'tadi: UNASSIGNED per_user
 * rejimida yashirin, konvertatsiya ustuniga bitimsiz tushib bo'lmaydi, faol lid esa "Keraksiz"ga aylanib
 * qolmasligi kerak. Bunday ustun qolmasa — null (voronkada boshqa bosqich bo'lmasa standart ustunlar ko'rinadi).
 */
export async function findFallbackLeadStageId(
  db: Pick<TransactionClient, "stage">,
  workspaceId: string,
  deletedStage: { id: string; pipelineId: string; stageType: StageType }
): Promise<string | null> {
  const siblingStages = await db.stage.findMany({
    where: {
      workspaceId,
      pipelineId: deletedStage.pipelineId,
      deletedAt: null,
      id: { not: deletedStage.id },
    },
    orderBy: { order: "asc" },
    select: { id: true, stageType: true },
  })
  const candidates = siblingStages
    .map((stage: { id: string; stageType: StageType }) => {
      const id = normalizeLeadStageId(stage.id) ?? stage.id
      return { id, stageType: resolveLeadStageType(id, stage.stageType) }
    })
    .filter((stage) => stage.id !== "UNASSIGNED" && stage.stageType !== StageType.won)
  const fallbackStage =
    candidates.find((stage) => stage.stageType === deletedStage.stageType) ??
    candidates.find((stage) => stage.stageType === StageType.normal)
  return fallbackStage?.id ?? (siblingStages.length === 0 ? "NEW" : null)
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
    select: { id: true, stageType: true },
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

  // Bitimga o'tgan lidning statusi CONVERTED bo'lib qoladi: konvertatsiya ustunisiz u doskadan yo'qolardi
  if (existingStage.stageType === StageType.won) {
    const otherWonStages = await prisma.stage.count({
      where: {
        workspaceId: params.workspaceId,
        pipelineId,
        deletedAt: null,
        stageType: StageType.won,
        id: { not: existingStage.id },
      },
    })
    if (otherWonStages === 0) {
      throw new Error("lead_stage_conversion_locked")
    }
  }

  const fallbackStageId = await findFallbackLeadStageId(prisma, params.workspaceId, {
    id: existingStage.id,
    pipelineId,
    stageType: existingStage.stageType,
  })
  if (!fallbackStageId) {
    throw new Error("lead_stage_last_open")
  }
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
  await invalidatePipelinesCache(params.workspaceId)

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
    case "lead_stage_conversion_locked":
      return "Bitimga o'tgan lidlar shu bosqichda turadi, shuning uchun uni o'chirib bo'lmaydi"
    case "lead_stage_last_open":
      return "Bu voronkadagi oxirgi ochiq bosqich. Avval yangi bosqich qo'shing, so'ng buni o'chiring"
    case "lead_stage_default_in_other_pipeline":
      return "Bu standart bosqich boshqa voronkaga biriktirilgan"
    default:
      return "Bosqich bilan ishlashda xatolik yuz berdi"
  }
}
