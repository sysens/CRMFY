import {
  assertNoIdentifierConflicts,
  getWorkspacePhoneCountry,
  normalizeEmail,
  normalizePhone,
} from "@/lib/server/contacts"
import { isValidPhoneInput } from "@/lib/shared/phone"
import { prisma } from "../db"
import { invalidateEntityCache } from "../db/cache"
import { recordTimelineEvent } from "../events"
import { mergeAutomationDetails } from "./automation-runtime-store"
import {
  ensureWorkspaceUserIds,
  fieldMapToJsonObject,
  parseKeyValueText,
  renderParsedFieldMap,
  TIMELINE_ENTITY_CONTACT,
  TIMELINE_ENTITY_DEAL,
  toPrismaJson,
  type ParsedFieldMap,
} from "./crm-action-utils"
import { dropInvalidForeignKeys } from "./workflow-item-actions"
import type {
  AddCustomerToExceptionsActionConfig,
  UpdateCompanyActionConfig,
  UpdateContactActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
import type { JsonObject } from "@/lib/shared/json"

const CONTACT_UPDATE_FIELDS = [
  "name",
  "phone",
  "email",
  "serviceTypeId",
  "universityId",
  "facultyId",
  "programId",
  "leadSourceId",
  "ownerId",
] as const

type ContactAutomationUpdateData = Partial<Record<(typeof CONTACT_UPDATE_FIELDS)[number], string | null>>

/** "kalit=qiymat" matnini o'qiydi. Bo'sh qator maydonni o'chirmaydi — tozalash uchun ochiq "null" yoziladi. */
function readFilledValues(valuesText: string, deal: AutomationContext["deal"]): ParsedFieldMap {
  const fields = renderParsedFieldMap(parseKeyValueText(valuesText), deal)
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => String(value).trim() !== ""))
}

async function buildContactUpdateData(
  workspaceId: string,
  contactId: string,
  values: ParsedFieldMap
): Promise<ContactAutomationUpdateData> {
  const data: ContactAutomationUpdateData = {}
  for (const field of CONTACT_UPDATE_FIELDS) {
    const value = values[field]
    if (value !== undefined) data[field] = value === null ? null : String(value).trim()
  }

  const defaultCountry = data.phone ? await getWorkspacePhoneCountry(workspaceId) : null
  if (data.phone) {
    if (!isValidPhoneInput(data.phone, { defaultCountry })) throw new Error("contact_phone_invalid")
    data.phone = normalizePhone(data.phone, defaultCountry)
  }
  if (data.email) data.email = normalizeEmail(data.email)
  if (data.ownerId && (await ensureWorkspaceUserIds(workspaceId, [data.ownerId])).length === 0) {
    throw new Error("invalid_owner")
  }
  await dropInvalidForeignKeys(workspaceId, data)
  await assertNoIdentifierConflicts({ workspaceId, contactId, email: data.email, phone: data.phone, defaultCountry })
  return data
}

export async function handleUpdateContactAction(config: UpdateContactActionConfig, context: AutomationContext) {
  const { ctx, deal } = context
  if (!deal.contactId) return
  const data = await buildContactUpdateData(
    ctx.workspaceId,
    deal.contactId,
    readFilledValues(config.valuesText, deal)
  )
  const fields = Object.keys(data)
  if (fields.length === 0) return

  await prisma.contact.update({
    where: { workspaceId_id: { workspaceId: ctx.workspaceId, id: deal.contactId } },
    data,
  })
  await invalidateEntityCache("contacts", ctx.workspaceId)

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_CONTACT,
    entityId: deal.contactId,
    type: "automation.contact_updated",
    payload: { dealId: deal.id, fields, via: "automation" },
  })
}

export async function handleUpdateCompanyAction(config: UpdateCompanyActionConfig, context: AutomationContext) {
  const { ctx, deal } = context
  const values = fieldMapToJsonObject(readFilledValues(config.valuesText, deal))
  const fields = Object.keys(values)
  if (fields.length === 0) return

  const entityType = deal.contactId ? "contact" : "deal"
  const entityId = deal.contactId ?? deal.id
  const detailsType = config.detailsType || "company"

  // Faqat yozilgan maydonlar yangilanadi, qolgan rekvizitlar saqlanadi.
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType,
    entityId,
    detailsType,
    values,
    updatedByUserId: deal.ownerId,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.company_details_updated",
    payload: { entityType, entityId, detailsType, fields, via: "automation" },
  })
}

export async function handleAddCustomerToExceptionsAction(
  config: AddCustomerToExceptionsActionConfig,
  { ctx, deal }: AutomationContext
) {
  const entityType = deal.contactId ? "contact" : "deal"
  const entityId = deal.contactId ?? deal.id
  const values: JsonObject = {
    repeatSalesExcluded: true,
    reason: config.reason ?? "",
    dealId: deal.id,
    updatedAt: new Date().toISOString(),
    via: "automation",
  }

  await prisma.crmEntityDetails.upsert({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: ctx.workspaceId,
        entityType,
        entityId,
        detailsType: "repeat_sales_exception",
      },
    },
    create: {
      workspaceId: ctx.workspaceId,
      entityType,
      entityId,
      detailsType: "repeat_sales_exception",
      valuesJson: toPrismaJson(values),
      updatedByUserId: deal.ownerId,
    },
    update: {
      valuesJson: toPrismaJson(values),
      updatedByUserId: deal.ownerId,
    },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.customer_exception_added",
    payload: { entityType, entityId, reason: config.reason ?? null, via: "automation" },
  })
}
