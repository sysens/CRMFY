import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { TRASH_RETENTION_DAYS } from "../constants"
import { AuditAction, recordAuditLog } from "./audit-logger"
import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { findFallbackLeadStageId, isDefaultLeadStageId } from "./lead-stages"
import { logger } from "./logger"
import { LIVE_PARENT_TASK_WHERE } from "./services/task/task.repository"
import { collectDeletableKeys, scheduleStoredFileCleanup } from "./stored-file-cleanup"

export type TrashableModel = 'contact' | 'deal' | 'task' | 'pipeline' | 'stage' | 'webform' | 'note' | 'lead'

const TRASHABLE_MODELS: TrashableModel[] = [
  'contact', 'deal', 'task', 'pipeline', 'stage', 'webform', 'note', 'lead'
]

/**
 * Avtomatik tozalash tartibi: avval bog'liq (child) yozuvlar, keyin ular murojaat
 * qiladigan (parent) yozuvlar. Masalan Deal → Contact/Lead (Restrict), Deal/Webform →
 * Stage/Pipeline. Shunda eski bitimlar o'chgach, ularning kontakt/bosqichlari ham
 * tozalanishi mumkin bo'ladi.
 */
const PURGE_ORDER: TrashableModel[] = [
  'note', 'task', 'deal', 'webform', 'lead', 'contact', 'stage', 'pipeline'
]

const PURGE_BATCH_SIZE = 200
const PURGE_MAX_BATCHES_PER_MODEL = 50

export function isValidTrashType(type: string): type is TrashableModel {
  return TRASHABLE_MODELS.includes(type as TrashableModel)
}

type TrashWhere = Record<string, unknown>

/**
 * Barcha trash modellarida umumiy maydonlar bor: id, workspaceId, deletedAt.
 * Delegate'larni bitta minimal interfeysga keltiramiz (har bir model uchun switch
 * takrorlanmasligi uchun).
 */
interface TrashDelegate {
  findMany(args: {
    where: TrashWhere
    select: { id: true; workspaceId: true }
    orderBy: { id: "asc" }
    take: number
  }): Promise<Array<{ id: string; workspaceId: string }>>
  updateMany(args: { where: TrashWhere; data: { deletedAt: null } }): Promise<{ count: number }>
  deleteMany(args: { where: TrashWhere }): Promise<{ count: number }>
}

function trashDelegate(db: TransactionClient | typeof prisma, model: TrashableModel): TrashDelegate {
  switch (model) {
    case 'contact':
      return db.contact as unknown as TrashDelegate
    case 'deal':
      return db.deal as unknown as TrashDelegate
    case 'task':
      return db.task as unknown as TrashDelegate
    case 'pipeline':
      return db.pipeline as unknown as TrashDelegate
    case 'stage':
      return db.stage as unknown as TrashDelegate
    case 'webform':
      return db.webform as unknown as TrashDelegate
    case 'note':
      return db.note as unknown as TrashDelegate
    case 'lead':
      return db.lead as unknown as TrashDelegate
    default:
      throw new Error(`Invalid trash type: ${model as string}`)
  }
}

export interface TrashSkippedItem {
  id: string
  /** Nima sababdan o'chirilmadi: hali ham shu yozuvga murojaat qilayotgan bog'liqliklar */
  referencedBy: Array<'deal' | 'webform' | 'automation_rule' | 'lead' | 'application'>
}

export interface TrashPurgeResult {
  count: number
  skipped: TrashSkippedItem[]
  /** O'chgan yozuvlarning ombordagi fayllari: tranzaksiyadan keyin scheduleStoredFileCleanup'ga beriladi */
  fileKeys?: string[]
}

/** Tiklash bloklandi: ota yozuv (voronka/bosqich/bitim...) o'chirilgan yoki kontaktning telefoni/emaili band. */
export class TrashRestoreBlockedError extends Error {
  readonly blockedIds: string[]

  constructor(message: string, blockedIds: string[]) {
    super(message)
    this.name = "TrashRestoreBlockedError"
    this.blockedIds = blockedIds
  }
}

async function findLiveParentIds(
  tx: TransactionClient,
  workspaceId: string,
  pipelineIds: string[],
  stageIds: string[]
): Promise<{ livePipelineIds: Set<string>; liveStageIds: Set<string> }> {
  const [pipelines, stages] = await Promise.all([
    pipelineIds.length > 0
      ? tx.pipeline.findMany({
          where: { workspaceId, id: { in: pipelineIds }, deletedAt: null },
          select: { id: true },
        })
      : Promise.resolve([] as Array<{ id: string }>),
    stageIds.length > 0
      ? tx.stage.findMany({
          where: { workspaceId, id: { in: stageIds }, deletedAt: null },
          select: { id: true },
        })
      : Promise.resolve([] as Array<{ id: string }>),
  ])

  return {
    livePipelineIds: new Set(pipelines.map((pipeline: { id: string }) => pipeline.id)),
    liveStageIds: new Set(stages.map((stage: { id: string }) => stage.id)),
  }
}

/**
 * Izoh faqat bitim/lid/kontakt ichida ko'rinadi — ularning hammasi savatchada bo'lsa, tiklangan izoh
 * hech qayerda topilmasdi. Vazifa ham o'zi tegishli yozuv savatchada turganda hech qayerda ko'rinmaydi
 * (LIVE_PARENT_TASK_WHERE).
 */
async function assertRestorableActivity(
  tx: TransactionClient,
  type: 'note' | 'task',
  itemIds: string[],
  workspaceId: string
): Promise<void> {
  const where = { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }

  if (type === 'task') {
    const tasks: Array<{ id: string }> = await tx.task.findMany({
      where: { ...where, NOT: LIVE_PARENT_TASK_WHERE },
      select: { id: true },
    })
    if (tasks.length === 0) return
    throw new TrashRestoreBlockedError(
      "Vazifani tiklab bo'lmaydi: u bog'langan bitim, lid yoki kontakt savatchada. Avval o'shani tiklang.",
      tasks.map((task) => task.id)
    )
  }

  const parent = { select: { deletedAt: true } } as const
  const notes: Array<{ id: string } & Record<'deal' | 'lead' | 'contact', { deletedAt: Date | null } | null>> =
    await tx.note.findMany({
      where,
      select: { id: true, deal: parent, lead: parent, contact: parent },
    })
  const blockedIds = notes
    .filter((note) => {
      const parents = [note.deal, note.lead, note.contact].filter((item) => item !== null)
      return parents.length > 0 && parents.every((item) => item.deletedAt !== null)
    })
    .map((note) => note.id)
  if (blockedIds.length === 0) return
  throw new TrashRestoreBlockedError(
    "Eslatmani tiklab bo'lmaydi: u bog'langan bitim, lid yoki kontakt savatchada. Avval o'shani tiklang.",
    blockedIds
  )
}

/**
 * Bitim / bosqich / veb-formani tiklashdan oldin uning voronkasi va bosqichi hali
 * mavjud (o'chirilmagan) ekanini tekshiradi. Aks holda tiklangan yozuv ko'rinmas
 * (o'chirilgan voronkada) qolib ketardi.
 */
async function assertRestorableParents(
  tx: TransactionClient,
  type: TrashableModel,
  itemIds: string[],
  workspaceId: string
): Promise<void> {
  if (type === 'note' || type === 'task') return assertRestorableActivity(tx, type, itemIds, workspaceId)
  if (type !== 'deal' && type !== 'stage' && type !== 'webform') return

  let rows: Array<{ id: string; pipelineId: string; stageId?: string }>
  if (type === 'deal') {
    rows = await tx.deal.findMany({
      where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
      select: { id: true, pipelineId: true, stageId: true },
    })
  } else if (type === 'webform') {
    rows = await tx.webform.findMany({
      where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
      select: { id: true, pipelineId: true, stageId: true },
    })
  } else {
    rows = await tx.stage.findMany({
      where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
      select: { id: true, pipelineId: true },
    })
  }

  if (rows.length === 0) return

  const pipelineIds = Array.from(new Set(rows.map((row) => row.pipelineId)))
  const stageIds = Array.from(
    new Set(rows.map((row) => row.stageId).filter((id): id is string => typeof id === "string"))
  )
  const { livePipelineIds, liveStageIds } = await findLiveParentIds(tx, workspaceId, pipelineIds, stageIds)

  const blockedIds = rows
    .filter((row) =>
      !livePipelineIds.has(row.pipelineId) ||
      (typeof row.stageId === "string" && !liveStageIds.has(row.stageId))
    )
    .map((row) => row.id)

  if (blockedIds.length === 0) return

  const message =
    type === 'stage'
      ? "Bosqichni tiklab bo'lmaydi: uning voronkasi o'chirilgan. Avval voronkani tiklang."
      : type === 'deal'
        ? "Bitimni tiklab bo'lmaydi: uning voronkasi yoki bosqichi o'chirilgan. Avval voronka va bosqichni tiklang."
        : "Veb-formani tiklab bo'lmaydi: uning voronkasi yoki bosqichi o'chirilgan. Avval voronka va bosqichni tiklang."

  throw new TrashRestoreBlockedError(message, blockedIds)
}

/**
 * Bitim o'chirilganda vazifa va izohlari ham aynan shu `deletedAt` bilan o'chiriladi
 * (softDeleteDealCascade). Faqat o'shalar tiklanadi — oldinroq alohida o'chirilganlari emas.
 */
async function restoreDealChildren(
  tx: TransactionClient,
  dealIds: string[],
  workspaceId: string
): Promise<void> {
  const deals: Array<{ id: string; deletedAt: Date | null }> = await tx.deal.findMany({
    where: { id: { in: dealIds }, workspaceId, deletedAt: { not: null } },
    select: { id: true, deletedAt: true },
  })

  for (const deal of deals) {
    const where = { workspaceId, dealId: deal.id, deletedAt: deal.deletedAt }
    await tx.task.updateMany({ where, data: { deletedAt: null } })
    await tx.note.updateMany({ where, data: { deletedAt: null } })
  }
}

/**
 * Lid savatchada yotganda uning maxsus bosqichi o'chirilgan bo'lishi mumkin (deleteLeadStage faqat jonli
 * lidlarni ko'chiradi) — u holda lid hech qaysi ustunda ko'rinmasdi, shuning uchun o'sha qoida bilan ko'chiriladi.
 */
async function moveLeadsFromDeletedStages(
  tx: TransactionClient,
  leadIds: string[],
  workspaceId: string
): Promise<void> {
  const where = { id: { in: leadIds }, workspaceId, deletedAt: { not: null } }
  const leads: Array<{ status: string }> = await tx.lead.findMany({
    where,
    select: { status: true },
    distinct: ["status"],
  })
  const customStageIds = leads.map((lead) => lead.status).filter((status) => !isDefaultLeadStageId(status))
  if (customStageIds.length === 0) return

  const stages = await tx.stage.findMany({
    where: { workspaceId, id: { in: customStageIds } },
    select: { id: true, pipelineId: true, stageType: true, deletedAt: true, pipeline: { select: { deletedAt: true } } },
  })

  for (const stageId of customStageIds) {
    const stage = stages.find((item) => item.id === stageId)
    const pipelineIsLive = stage !== undefined && stage.pipeline.deletedAt === null
    if (pipelineIsLive && stage.deletedAt === null) continue

    await tx.lead.updateMany({
      where: { ...where, status: stageId },
      data: {
        status: (pipelineIsLive && (await findFallbackLeadStageId(tx, workspaceId, stage))) || "NEW",
        statusChangedAt: new Date(),
      },
    })
  }
}

export async function restoreTrashItems(
  tx: TransactionClient,
  type: TrashableModel,
  itemIds: string[],
  workspaceId: string
): Promise<{ count: number }> {
  if (!isValidTrashType(type)) {
    throw new Error(`Invalid trash type: ${type as string}`)
  }

  await assertRestorableParents(tx, type, itemIds, workspaceId)
  if (type === 'deal') await restoreDealChildren(tx, itemIds, workspaceId)
  if (type === 'lead') await moveLeadsFromDeletedStages(tx, itemIds, workspaceId)

  try {
    return await trashDelegate(tx, type).updateMany({
      where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
      data: { deletedAt: null },
    })
  } catch (error) {
    if (type === 'contact' && error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      throw new TrashRestoreBlockedError(
        "Kontaktni tiklab bo'lmaydi: uning telefoni yoki emaili boshqa kontaktda ishlatilmoqda.",
        itemIds
      )
    }
    throw error
  }
}

function addReference(
  map: Map<string, Set<TrashSkippedItem['referencedBy'][number]>>,
  id: string,
  kind: TrashSkippedItem['referencedBy'][number]
) {
  const existing = map.get(id)
  if (existing) {
    existing.add(kind)
  } else {
    map.set(id, new Set([kind]))
  }
}

/**
 * Bosqichlarga hali murojaat qilayotgan yozuvlar: bitimlar (o'chirilganlari ham — ular
 * cascade bilan yo'qolib ketmasligi kerak), veb-formalar, avtomatlashtirish qoidalari
 * (SET NULL qoidani barcha bosqichlarga tarqatib yuborardi) va lid statuslari.
 */
async function findStageReferences(
  tx: TransactionClient,
  workspaceId: string,
  stageIds: string[]
): Promise<Map<string, Set<TrashSkippedItem['referencedBy'][number]>>> {
  const references = new Map<string, Set<TrashSkippedItem['referencedBy'][number]>>()
  if (stageIds.length === 0) return references

  const [deals, webforms, rules, leads] = await Promise.all([
    tx.deal.findMany({
      where: { workspaceId, stageId: { in: stageIds } },
      select: { stageId: true },
      distinct: ["stageId"],
    }),
    tx.webform.findMany({
      where: { workspaceId, stageId: { in: stageIds } },
      select: { stageId: true },
      distinct: ["stageId"],
    }),
    tx.automationRule.findMany({
      where: { workspaceId, stageId: { in: stageIds } },
      select: { stageId: true },
      distinct: ["stageId"],
    }),
    tx.lead.findMany({
      where: { workspaceId, status: { in: stageIds } },
      select: { status: true },
      distinct: ["status"],
    }),
  ])

  for (const row of deals as Array<{ stageId: string }>) addReference(references, row.stageId, 'deal')
  for (const row of webforms as Array<{ stageId: string }>) addReference(references, row.stageId, 'webform')
  for (const row of rules as Array<{ stageId: string | null }>) {
    if (row.stageId) addReference(references, row.stageId, 'automation_rule')
  }
  for (const row of leads as Array<{ status: string }>) addReference(references, row.status, 'lead')

  return references
}

async function findPipelineReferences(
  tx: TransactionClient,
  workspaceId: string,
  pipelineIds: string[]
): Promise<Map<string, Set<TrashSkippedItem['referencedBy'][number]>>> {
  const references = new Map<string, Set<TrashSkippedItem['referencedBy'][number]>>()
  if (pipelineIds.length === 0) return references

  const [deals, webforms, rules, stages] = await Promise.all([
    tx.deal.findMany({
      where: { workspaceId, pipelineId: { in: pipelineIds } },
      select: { pipelineId: true },
      distinct: ["pipelineId"],
    }),
    tx.webform.findMany({
      where: { workspaceId, pipelineId: { in: pipelineIds } },
      select: { pipelineId: true },
      distinct: ["pipelineId"],
    }),
    tx.automationRule.findMany({
      where: { workspaceId, pipelineId: { in: pipelineIds } },
      select: { pipelineId: true },
      distinct: ["pipelineId"],
    }),
    // Voronka o'chsa uning BARCHA bosqichlari cascade bilan o'chadi — ularga
    // bog'liq yozuvlar ham voronkani bloklaydi.
    tx.stage.findMany({
      where: { workspaceId, pipelineId: { in: pipelineIds } },
      select: { id: true, pipelineId: true },
    }),
  ])

  for (const row of deals as Array<{ pipelineId: string }>) addReference(references, row.pipelineId, 'deal')
  for (const row of webforms as Array<{ pipelineId: string }>) addReference(references, row.pipelineId, 'webform')
  for (const row of rules as Array<{ pipelineId: string | null }>) {
    if (row.pipelineId) addReference(references, row.pipelineId, 'automation_rule')
  }

  const stageRows = stages as Array<{ id: string; pipelineId: string }>
  const stageReferences = await findStageReferences(
    tx,
    workspaceId,
    stageRows.map((stage) => stage.id)
  )
  for (const stage of stageRows) {
    const kinds = stageReferences.get(stage.id)
    if (!kinds) continue
    for (const kind of kinds) addReference(references, stage.pipelineId, kind)
  }

  return references
}

/** Kontakt o'chsa arizalari (to'lov, viza va muddatlari bilan) cascade orqali yo'qoladi. */
async function findContactReferences(
  tx: TransactionClient,
  workspaceId: string,
  contactIds: string[]
): Promise<Map<string, Set<TrashSkippedItem['referencedBy'][number]>>> {
  const references = new Map<string, Set<TrashSkippedItem['referencedBy'][number]>>()
  if (contactIds.length === 0) return references

  const applications: Array<{ contactId: string }> = await tx.application.findMany({
    where: { workspaceId, contactId: { in: contactIds } },
    select: { contactId: true },
    distinct: ["contactId"],
  })
  for (const row of applications) addReference(references, row.contactId, 'application')

  return references
}

/** O'chgan yozuvning maydon qiymatlari va rekvizitlarini o'chiradi (ularda FK yo'q), fayl maydonlarining qiymatini qaytaradi. */
async function deleteFieldValues(
  tx: TransactionClient,
  type: 'contact' | 'deal' | 'lead',
  itemIds: string[],
  workspaceId: string
): Promise<unknown[]> {
  // Shu orada tiklangan yozuv deleteMany'dan omon qoladi: uning maydonlariga tegilmaydi
  const remaining = await trashDelegate(tx, type).findMany({
    where: { id: { in: itemIds }, workspaceId },
    select: { id: true, workspaceId: true },
    orderBy: { id: "asc" },
    take: itemIds.length,
  })
  const remainingIds = new Set(remaining.map((row) => row.id))
  const where = { workspaceId, entityType: type, entityId: { in: itemIds.filter((id) => !remainingIds.has(id)) } }

  const files = await tx.customFieldValue.findMany({
    where: { ...where, field: { type: 'file' } },
    select: { valueString: true, valueJson: true },
  })
  await tx.customFieldValue.deleteMany({ where })
  await tx.crmEntityDetails.deleteMany({ where })
  return files
}

/**
 * Trash'dagi yozuvlarni butunlay o'chiradi. Voronka/bosqichlar hali biror bitim
 * (o'chirilgan bitimlar ham), veb-forma, avtomatlashtirish qoidasi yoki lid tomonidan
 * ishlatilayotgan bo'lsa, kontaktda esa ariza bo'lsa O'CHIRILMAYDI (cascade orqali jonli
 * yozuvlar yo'qolmasligi uchun) — ular `skipped` ro'yxatida qaytariladi.
 */
export async function permanentlyDeleteTrashItems(
  tx: TransactionClient,
  type: TrashableModel,
  itemIds: string[],
  workspaceId: string,
  options: { deletedBefore?: Date } = {}
): Promise<TrashPurgeResult> {
  if (!isValidTrashType(type)) {
    throw new Error(`Invalid trash type: ${type as string}`)
  }

  const deletedAtFilter = options.deletedBefore ? { lt: options.deletedBefore } : { not: null }
  let candidateIds = Array.from(new Set(itemIds))
  const skipped: TrashSkippedItem[] = []

  if (type === 'pipeline' || type === 'stage' || type === 'contact') {
    const trashed = await trashDelegate(tx, type).findMany({
      where: { id: { in: candidateIds }, workspaceId, deletedAt: deletedAtFilter },
      select: { id: true, workspaceId: true },
      orderBy: { id: "asc" },
      take: candidateIds.length,
    })
    const trashedIds = trashed.map((row) => row.id)
    const references =
      type === 'pipeline'
        ? await findPipelineReferences(tx, workspaceId, trashedIds)
        : type === 'stage'
          ? await findStageReferences(tx, workspaceId, trashedIds)
          : await findContactReferences(tx, workspaceId, trashedIds)

    candidateIds = []
    for (const id of trashedIds) {
      const kinds = references.get(id)
      if (kinds && kinds.size > 0) {
        skipped.push({ id, referencedBy: Array.from(kinds) })
      } else {
        candidateIds.push(id)
      }
    }

    if (skipped.length > 0) {
      logger.warn(
        { workspaceId, type, skipped },
        "[trash] purge skipped items that are still referenced"
      )
    }

    if (candidateIds.length === 0) {
      return { count: 0, skipped }
    }
  }

  if (type === 'deal') {
    // Bitim bilan savatchaga tushgan vazifa va izohlar RESTRICT FK orqali uni o'chirishga qo'ymaydi
    const where = {
      workspaceId,
      dealId: { in: candidateIds },
      deal: { deletedAt: deletedAtFilter },
      deletedAt: deletedAtFilter,
    }
    await tx.task.deleteMany({ where })
    await tx.note.deleteMany({ where })
  }

  // Savatchadagi lid/kontaktning o'chirilmagan vazifalari hech qayerda ko'rinmaydi: foydalanuvchi ularni
  // o'zi o'chira olmaydi, RESTRICT FK esa lid yoki kontaktni abadiy savatchada ushlab turardi
  if (type === 'lead') {
    await tx.task.deleteMany({
      where: { workspaceId, deletedAt: null, dealId: null, leadId: { in: candidateIds }, lead: { deletedAt: deletedAtFilter } },
    })
  } else if (type === 'contact') {
    await tx.task.deleteMany({
      where: {
        workspaceId,
        deletedAt: null,
        dealId: null,
        leadId: null,
        contactId: { in: candidateIds },
        contact: { deletedAt: deletedAtFilter },
      },
    })
  }

  const avatars = type === 'contact'
    ? await tx.contact.findMany({
        where: { id: { in: candidateIds }, workspaceId, avatarUrl: { not: null } },
        select: { avatarUrl: true },
      })
    : []

  const result = await trashDelegate(tx, type).deleteMany({
    where: { id: { in: candidateIds }, workspaceId, deletedAt: deletedAtFilter },
  })

  if (result.count === 0 || (type !== 'contact' && type !== 'deal' && type !== 'lead')) {
    return { count: result.count, skipped }
  }

  const files = await deleteFieldValues(tx, type, candidateIds, workspaceId)
  // Tiklangan kontakt rasmi ham shu ro'yxatga tushishi mumkin: hali ishlatilayotgan fayl o'chirilmaydi
  const fileKeys = collectDeletableKeys([...files, ...avatars], workspaceId)
  return { count: result.count, skipped, ...(fileKeys.length > 0 ? { fileKeys } : {}) }
}

/** Avtomatik tozalash: o'chirish va PURGE audit yozuvi bitta tranzaksiyada. */
async function purgeInTransaction(
  model: TrashableModel,
  workspaceId: string,
  ids: string[],
  deletedBefore: Date
): Promise<number> {
  const result = await prisma.$transaction(async (tx: TransactionClient) => {
    const purgeResult = await permanentlyDeleteTrashItems(tx, model, ids, workspaceId, { deletedBefore })

    // Faqat haqiqatan o'chirilganda audit yoziladi (bloklangan elementlar har kuni
    // qayta tekshiriladi — ular logger orqali qayd etiladi, audit'ni to'ldirmaydi).
    if (purgeResult.count > 0) {
      await recordAuditLog({
        workspaceId,
        action: AuditAction.PURGE,
        entityType: model,
        entityId: "auto-purge",
        ipAddress: "system",
        userAgent: "trash-retention-worker",
        payload: {
          reason: `trash_retention_${TRASH_RETENTION_DAYS}d`,
          candidateIds: ids,
          count: purgeResult.count,
          skipped: purgeResult.skipped,
        },
      }, { db: tx, strict: true })
    }

    return purgeResult
  })
  await scheduleStoredFileCleanup(workspaceId, result.fileKeys)
  return result.count
}

async function purgeBatchForWorkspace(
  model: TrashableModel,
  workspaceId: string,
  ids: string[],
  deletedBefore: Date
): Promise<number> {
  try {
    return await purgeInTransaction(model, workspaceId, ids, deletedBefore)
  } catch (err) {
    // Odatda Restrict FK (masalan, kontaktga hali jonli bitim bog'langan). Bitta yozuv
    // butun partiyani to'xtatib qo'ymasligi uchun bittalab urinib ko'ramiz.
    logger.warn(
      { err, model, workspaceId, batchSize: ids.length },
      "[trash] batch purge failed, retrying item by item"
    )
  }

  let count = 0
  const failedIds: string[] = []
  for (const id of ids) {
    try {
      count += await purgeInTransaction(model, workspaceId, [id], deletedBefore)
    } catch {
      failedIds.push(id)
    }
  }

  if (failedIds.length > 0) {
    logger.warn(
      { model, workspaceId, failedIds },
      "[trash] some items could not be purged (still referenced)"
    )
  }

  return count
}

export async function purgeOldTrash(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now)
  cutoff.setDate(cutoff.getDate() - TRASH_RETENTION_DAYS)

  let totalCount = 0

  for (const modelName of PURGE_ORDER) {
    try {
      let cursor: string | undefined

      for (let batch = 0; batch < PURGE_MAX_BATCHES_PER_MODEL; batch += 1) {
        const rows = await trashDelegate(prisma, modelName).findMany({
          where: {
            deletedAt: { lt: cutoff },
            ...(cursor ? { id: { gt: cursor } } : {}),
          },
          select: { id: true, workspaceId: true },
          orderBy: { id: "asc" },
          take: PURGE_BATCH_SIZE,
        })

        if (rows.length === 0) break
        cursor = rows[rows.length - 1].id

        const idsByWorkspace = new Map<string, string[]>()
        for (const row of rows) {
          const list = idsByWorkspace.get(row.workspaceId)
          if (list) list.push(row.id)
          else idsByWorkspace.set(row.workspaceId, [row.id])
        }

        for (const [workspaceId, ids] of idsByWorkspace) {
          totalCount += await purgeBatchForWorkspace(modelName, workspaceId, ids, cutoff)
        }

        if (rows.length < PURGE_BATCH_SIZE) break
      }
    } catch (err) {
      logger.error({ err, model: modelName }, `Failed to purge trash for ${modelName}`)
    }
  }

  return totalCount
}
