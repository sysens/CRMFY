/**
 * Public webform / webhook orqali kelgan lidlarni saqlash uchun umumiy yordamchilar.
 *
 * Xavfsizlik qoidalari:
 * - Anonim (public) kirish mavjud contact'ning identifikatorlarini (email/phone) va
 *   to'ldirilgan maydonlarini HECH QACHON o'zgartirmaydi — faqat bo'sh `name` va
 *   `leadSourceId` to'ldiriladi. Yuborilgan email/phone lead va submission payload'ida saqlanadi.
 * - Custom field'lar faqat ruxsat etilgan kalitlar bo'yicha (forma fieldsJson'ida sozlangan)
 *   map qilinadi va asosiy transaction commit bo'lgandan KEYIN alohida yoziladi — ularning
 *   DB xatosi (masalan numeric overflow) asosiy interactive transaction'ni abort qilmaydi.
 * - Unique (P2002) poygasida transaction rollback bo'lgach, yangi transaction'da qayta urinamiz:
 *   qayta o'qishda parallel yaratilgan contact topiladi.
 */

import { z } from "zod"

import { isValidPhoneInput, normalizePhoneNumber } from "@/lib/shared/phone"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

import { findContactByIdentifiers } from "@/lib/server/contacts"
import { upsertCustomFieldValues, type CustomFieldValueInput } from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { findLeadColumnId } from "@/lib/server/lead-columns"
import { listLeadStages, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { logger } from "@/lib/server/logger"
import { deriveLeadStatusFromStage, isClosedWebformStage, type WebformLeadStage } from "@/lib/server/webforms/lead-status"

export type WebformPayloadValue = string | number | boolean | null

export interface WebformFieldDefinition {
  key: string
  label: string
  type: string
  required?: boolean
}

const MAX_CUSTOM_FIELD_KEYS = 100

const webformEmailSchema = z.string().trim().toLowerCase().email().max(255)

/** Yaroqsiz email lidga yozilmaydi (keyin CRM uni qabul qilmaydi) — asl matn submission payload'ida qoladi. */
export function parseWebformEmail(value: unknown): string | null {
  const parsed = webformEmailSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** Chala raqam ("12") saqlanmaydi: dedup shu raqam bo'yicha begona odamlarni bitta mijozga birlashtirardi. */
export function parseWebformPhone(value: string | null, defaultCountry: string | null): string | null {
  return value && isValidPhoneInput(value, { defaultCountry }) ? normalizePhoneNumber(value, { defaultCountry }) : null
}

/** Postgres matn va jsonb ichida NUL belgisini qabul qilmaydi — u bilan kelgan ariza butunlay yo'qolardi. */
export function stripNulCharacters<T>(payload: Record<string, T>): Record<string, T> {
  const strip = <V>(value: V): V => (typeof value === "string" ? (value.replaceAll("\0", "") as V) : value)
  return Object.fromEntries(Object.entries(payload).map(([key, value]) => [strip(key), strip(value)]))
}

/** fieldsJson (Json) ni xavfsiz parse qiladi — noto'g'ri elementlar tashlab yuboriladi. */
export function parseWebformFields(fieldsJson: unknown): WebformFieldDefinition[] {
  if (!Array.isArray(fieldsJson)) return []

  const fields: WebformFieldDefinition[] = []
  for (const entry of fieldsJson) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
    const candidate = entry as Record<string, unknown>
    if (typeof candidate.key !== "string" || !candidate.key.trim()) continue
    fields.push({
      key: candidate.key,
      label: typeof candidate.label === "string" ? candidate.label : candidate.key,
      type: typeof candidate.type === "string" ? candidate.type : "text",
      required: candidate.required === true,
    })
  }
  return fields
}

export function getConfiguredWebformFieldKeys(fieldsJson: unknown): Set<string> {
  return new Set(parseWebformFields(fieldsJson).map((field) => field.key))
}

export interface WebformLeadTarget {
  status: string
  /** Lid egasiz yaratiladi va operatorlarga navbat bilan beriladi */
  distribute: boolean
  createsDeal: boolean
}

/**
 * Lid voronkasida lid o'z statusi bilan turadi, bitim yaratilmaydi: u bitimlar bo'limida ko'rinmaydi,
 * statistikani buzadi va bosqichni o'chirishga to'sqinlik qiladi.
 */
export async function resolveWebformLeadTarget(webform: {
  workspaceId: string
  pipelineId: string
  pipeline: { entityType: string; deletedAt: Date | null } | null
  stage: (WebformLeadStage & { deletedAt: Date | null }) | null
}): Promise<WebformLeadTarget> {
  // Forma saqlangandan keyin bosqich yakuniyga aylantirilgan bo'lishi mumkin
  const isStageClosed = webform.stage ? isClosedWebformStage(webform.stage) : false
  if (webform.pipeline?.entityType !== "leads") {
    // O'chirilgan voronkada bitim ham, uning bosqichidagi lid ham ko'rinmaydi — lid NEW ustuniga tushadi
    const isPipelineDeleted = Boolean(webform.pipeline?.deletedAt)
    const liveStage = isPipelineDeleted || webform.stage?.deletedAt || isStageClosed ? null : webform.stage
    return { status: deriveLeadStatusFromStage(liveStage), distribute: false, createsDeal: !isPipelineDeleted }
  }

  const leadStages = await listLeadStages(webform.workspaceId, webform.pipelineId)
  const chosenStatus = normalizeLeadStageId(webform.stage?.id) ?? "NEW"
  // Yakuniy ustunga yangi lid tushmaydi, o'chirilgan ustun yoki voronkadagi lidni hech kim ko'rmaydi.
  const canHoldLead =
    !isStageClosed &&
    !webform.pipeline.deletedAt &&
    findLeadColumnId(leadStages, chosenStatus) !== null
  const status = canHoldLead ? chosenStatus : "NEW"
  const workspace = await prisma.workspace.findUnique({
    where: { id: webform.workspaceId },
    select: { inboxRoutingMode: true },
  })
  if (workspace?.inboxRoutingMode === "centralized") {
    // Tarqatilgan lid NEW ustuniga tushadi, shuning uchun boshqa ustun tanlangan forma lidi tarqatilmaydi.
    if (status === "UNASSIGNED" || findLeadColumnId(leadStages, status) === findLeadColumnId(leadStages, "NEW")) {
      return { status: "UNASSIGNED", distribute: true, createsDeal: false }
    }
  }

  // "Saralanmaganlar" ustuni faqat markaziy rejimda ko'rinadi.
  return { status: status === "UNASSIGNED" ? "NEW" : status, distribute: false, createsDeal: false }
}

/** Forma bosqichi keyin o'chirilgan yoki yakuniy bo'lsa, bitim voronkaning birinchi tirik bosqichiga tushadi — aks holda doskada ko'rinmaydi */
export async function resolveWebformDealStageId(webform: {
  workspaceId: string
  pipelineId: string
  stageId: string
  stage: (WebformLeadStage & { deletedAt: Date | null }) | null
}): Promise<string> {
  if (!webform.stage || (!webform.stage.deletedAt && !isClosedWebformStage(webform.stage))) return webform.stageId
  const liveStage = await prisma.stage.findFirst({
    where: { workspaceId: webform.workspaceId, pipelineId: webform.pipelineId, deletedAt: null },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  })
  return liveStage?.id ?? webform.stageId
}

export interface ResolveWebformContactInput {
  workspaceId: string
  name: string
  email: string | null
  phone: string | null
  /** Workspace mamlakati — mavjud contact mahalliy formatdagi raqam bilan ham topilishi uchun */
  phoneCountry: string | null
  leadSourceId: string
}

/**
 * Contact'ni topadi yoki yaratadi. Mavjud contact uchun faqat bo'sh maydonlar to'ldiriladi;
 * email/phone (identifikatorlar) hech qachon yozilmaydi.
 */
export async function resolveWebformContact(
  tx: TransactionClient,
  input: ResolveWebformContactInput
): Promise<string> {
  const existing = await findContactByIdentifiers({
    workspaceId: input.workspaceId,
    email: input.email,
    phone: input.phone,
    defaultCountry: input.phoneCountry,
    db: tx,
  })

  if (existing) {
    const data: { name?: string; leadSourceId?: string } = {}
    if (!existing.name?.trim() && input.name.trim()) {
      data.name = input.name
    }
    if (!existing.leadSourceId) {
      data.leadSourceId = input.leadSourceId
    }

    if (data.name !== undefined || data.leadSourceId !== undefined) {
      await tx.contact.update({
        where: { id: existing.id },
        data,
        select: { id: true },
      })
    }

    return existing.id
  }

  const created = await tx.contact.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.name,
      email: input.email,
      phone: input.phone,
      leadSourceId: input.leadSourceId,
    },
    select: { id: true },
  })
  return created.id
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  )
}

/**
 * Operatsiyani (odatda butun `prisma.$transaction`) P2002 bo'lsa qayta ishga tushiradi.
 * Qayta urinish muvaffaqiyatsiz transaction TASHQARISIDA, yangi transaction bilan bajariladi.
 */
export async function runWithUniqueConstraintRetry<T>(
  operation: () => Promise<T>,
  context: { webformId: string; maxAttempts?: number }
): Promise<T> {
  const maxAttempts = Math.max(1, context.maxAttempts ?? 2)

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      if (attempt >= maxAttempts || !isUniqueConstraintError(error)) {
        throw error
      }
      logger.warn(
        { err: error, webformId: context.webformId, attempt },
        "Webform intake hit a unique constraint race; retrying in a new transaction"
      )
    }
  }
}

/**
 * Payload'dagi qo'shimcha kalitlarni lead custom field definition'lariga map qiladi.
 * `allowedKeys === null` — har qanday lead custom field kaliti (faqat autentifikatsiyalangan webhook uchun).
 * Faqat o'qish; transaction'dan oldin chaqiriladi.
 */
export async function resolveWebformCustomFieldValues(params: {
  workspaceId: string
  payload: Record<string, unknown>
  allowedKeys: ReadonlySet<string> | null
  reservedKeys: ReadonlySet<string>
}): Promise<CustomFieldValueInput[]> {
  const candidateKeys = Object.keys(params.payload)
    .filter((key) => !params.reservedKeys.has(key))
    .filter((key) => params.allowedKeys === null || params.allowedKeys.has(key))
    .filter((key) => {
      const value = params.payload[key]
      return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    })
    .slice(0, MAX_CUSTOM_FIELD_KEYS)

  if (candidateKeys.length === 0) return []

  const definitions = await prisma.customFieldDefinition.findMany({
    where: {
      workspaceId: params.workspaceId,
      entityType: CustomFieldEntityType.lead,
      deletedAt: null,
      key: { in: candidateKeys },
    },
    select: { id: true, key: true },
  })

  return definitions.map((definition: { id: string; key: string }) => ({
    fieldId: definition.id,
    value: params.payload[definition.key] as WebformPayloadValue,
  }))
}

/**
 * Custom field qiymatlarini asosiy transaction commit bo'lgandan keyin, o'zining alohida
 * transaction'ida yozadi. Xato lid yaratilishini bekor qilmaydi — faqat log qilinadi.
 */
export async function applyWebformCustomFieldValues(params: {
  workspaceId: string
  webformId: string
  leadId: string
  values: CustomFieldValueInput[]
}): Promise<void> {
  if (params.values.length === 0) return

  try {
    await upsertCustomFieldValues({
      workspaceId: params.workspaceId,
      entityType: CustomFieldEntityType.lead,
      entityId: params.leadId,
      values: params.values,
    })
  } catch (error) {
    logger.warn(
      { err: error, webformId: params.webformId, leadId: params.leadId },
      "Webform custom field mapping failed"
    )
  }
}
