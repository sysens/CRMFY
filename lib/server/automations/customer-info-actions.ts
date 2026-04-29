import { prisma } from "../db"
import { recordTimelineEvent } from "../events"
import {
  fieldMapToJsonObject,
  parseKeyValueText,
  renderParsedFieldMap,
  TIMELINE_ENTITY_CONTACT,
  TIMELINE_ENTITY_DEAL,
  toPrismaJson,
} from "./crm-action-utils"
import type {
  AddCustomerToExceptionsActionConfig,
  UpdateCompanyActionConfig,
  UpdateContactActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
import type { JsonObject } from "@/lib/shared/json"

type ContactAutomationUpdateData = {
  name?: string | null
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  leadSourceId?: string | null
  ownerId?: string | null
}

function nullableString(value: string | number | boolean | null): string | null {
  if (value === null) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function buildContactUpdateData(fieldsText: string, context: AutomationContext): ContactAutomationUpdateData {
  const fields = renderParsedFieldMap(parseKeyValueText(fieldsText), context.deal)
  const data: ContactAutomationUpdateData = {}

  for (const [field, value] of Object.entries(fields)) {
    switch (field) {
      case "name":
        data.name = nullableString(value)
        break
      case "phone":
        data.phone = nullableString(value)
        break
      case "email":
        data.email = nullableString(value)
        break
      case "serviceTypeId":
        data.serviceTypeId = nullableString(value)
        break
      case "universityId":
        data.universityId = nullableString(value)
        break
      case "facultyId":
        data.facultyId = nullableString(value)
        break
      case "programId":
        data.programId = nullableString(value)
        break
      case "leadSourceId":
        data.leadSourceId = nullableString(value)
        break
      case "ownerId":
        data.ownerId = nullableString(value)
        break
      default:
        break
    }
  }

  return data
}

export async function handleUpdateContactAction(config: UpdateContactActionConfig, context: AutomationContext) {
  const { ctx, deal } = context
  if (!deal.contactId) return
  const data = buildContactUpdateData(config.valuesText, context)
  const fields = Object.keys(data)
  if (fields.length === 0) return

  await prisma.contact.update({
    where: { workspaceId_id: { workspaceId: ctx.workspaceId, id: deal.contactId } },
    data,
  })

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
  const renderedValues = renderParsedFieldMap(parseKeyValueText(config.valuesText), deal)
  const valuesJson = fieldMapToJsonObject(renderedValues)

  const entityType = deal.contactId ? "contact" : "deal"
  const entityId = deal.contactId ?? deal.id
  const detailsType = config.detailsType || "company"

  await prisma.crmEntityDetails.upsert({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: ctx.workspaceId,
        entityType,
        entityId,
        detailsType,
      },
    },
    create: {
      workspaceId: ctx.workspaceId,
      entityType,
      entityId,
      detailsType,
      valuesJson: toPrismaJson(valuesJson),
      updatedByUserId: deal.ownerId,
    },
    update: {
      valuesJson: toPrismaJson(valuesJson),
      updatedByUserId: deal.ownerId,
    },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.company_details_updated",
    payload: { entityType, entityId, detailsType, fields: Object.keys(valuesJson), via: "automation" },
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
