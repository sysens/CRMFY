import type { InputJsonValue } from "@prisma/client/runtime/client"
import { prisma } from "../db"
import { emitEvent, recordTimelineEvent } from "../events"
import type { JsonObject } from "@/lib/shared/json"
import type { AutomationContext, DealContext } from "./types"
import type {
  CreateDocumentActionConfig,
  GetEntityDetailsValuesActionConfig,
  SendDocumentForSignatureActionConfig,
  UpdateEntityDetailsActionConfig,
} from "./schemas"
import {
  createDocumentRecord,
  deliverSignatureLink,
  parseKeyValueText,
  toJsonObject,
} from "./document-runtime"

const TIMELINE_ENTITY_DEAL = "deal"

async function emitDocumentCreated(input: {
  workspaceId: string
  deal: DealContext
  document: {
    id: string
    templateId: string | null
    createdByUserId: string | null
  }
}) {
  await emitEvent({
    name: "document.created",
    workspaceId: input.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: input.deal.id,
    payload: {
      dealId: input.deal.id,
      documentId: input.document.id,
      templateId: input.document.templateId,
      createdByUserId: input.document.createdByUserId,
      via: "automation",
    },
  })
}

export async function handleCreateDocumentAction(
  config: CreateDocumentActionConfig,
  { ctx, deal }: AutomationContext
) {
  const { document, publicUrl } = await createDocumentRecord({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    status: "created",
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.document_created",
    payload: {
      documentId: document.id,
      templateId: document.templateId ?? null,
      publicUrl,
      waitForPdf: config.waitForPdf,
      withSignatureAndStamp: config.withSignatureAndStamp,
      via: "automation",
    },
  })

  await emitDocumentCreated({ workspaceId: ctx.workspaceId, deal, document })
}

export async function handleSendDocumentForSignatureAction(
  config: SendDocumentForSignatureActionConfig,
  { ctx, deal }: AutomationContext
) {
  const { document, details, publicUrl } = await createDocumentRecord({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    status: "sent_for_signature",
    senderName: config.senderFullName || undefined,
  })

  const delivery = await deliverSignatureLink({
    workspaceId: ctx.workspaceId,
    documentId: document.id,
    config,
    deal,
    details,
    publicUrl,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: delivery.delivered ? "automation.document_signature_sent" : "automation.document_signature_skipped",
    payload: {
      documentId: document.id,
      templateId: document.templateId ?? null,
      publicUrl,
      deliveryMethod: delivery.method,
      delivered: delivery.delivered,
      reason: delivery.reason ?? null,
      accountId: delivery.accountId ?? null,
      via: "automation",
    },
  })

  await emitDocumentCreated({ workspaceId: ctx.workspaceId, deal, document })
}

function resolveDetailsTarget(deal: DealContext, entityType: "contact" | "deal"): string | null {
  if (entityType === "deal") return deal.id
  return deal.contactId
}

export async function handleUpdateEntityDetailsAction(
  config: UpdateEntityDetailsActionConfig,
  { ctx, deal }: AutomationContext
) {
  const entityId = resolveDetailsTarget(deal, config.entityType)
  if (!entityId) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: deal.id,
      type: "automation.entity_details_skipped",
      payload: { entityType: config.entityType, reason: "target_not_found", via: "automation" },
    })
    return
  }

  // Formadagi to'ldirilmagan "taxId=" qatori saqlangan qiymatni o'chirmasin.
  const values = Object.fromEntries(
    Object.entries(parseKeyValueText(config.valuesText)).filter(([, value]) => value !== "")
  )
  const existing = await prisma.crmEntityDetails.findUnique({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: ctx.workspaceId,
        entityType: config.entityType,
        entityId,
        detailsType: config.detailsType,
      },
    },
    select: { valuesJson: true },
  })
  const mergedValues = { ...toJsonObject(existing?.valuesJson ?? null), ...values }

  await prisma.crmEntityDetails.upsert({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: ctx.workspaceId,
        entityType: config.entityType,
        entityId,
        detailsType: config.detailsType,
      },
    },
    create: {
      workspaceId: ctx.workspaceId,
      entityType: config.entityType,
      entityId,
      detailsType: config.detailsType,
      valuesJson: mergedValues as InputJsonValue,
      updatedByUserId: deal.ownerId ?? undefined,
    },
    update: {
      valuesJson: mergedValues as InputJsonValue,
      updatedByUserId: deal.ownerId ?? undefined,
    },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.entity_details_updated",
    payload: {
      entityType: config.entityType,
      entityId,
      detailsType: config.detailsType,
      fieldKeys: Object.keys(values),
      via: "automation",
    },
  })
}

export async function handleGetEntityDetailsValuesAction(
  config: GetEntityDetailsValuesActionConfig,
  { ctx, deal }: AutomationContext
) {
  const entityId = resolveDetailsTarget(deal, config.entityType)
  if (!entityId || !config.writeToTimeline) return

  const details = await prisma.crmEntityDetails.findUnique({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: ctx.workspaceId,
        entityType: config.entityType,
        entityId,
        detailsType: config.detailsType,
      },
    },
    select: { valuesJson: true },
  })
  const values = toJsonObject(details?.valuesJson ?? null)
  const pickedValues: JsonObject = {}
  const fields = config.fields.length > 0 ? config.fields : Object.keys(values)
  for (const field of fields) {
    pickedValues[field] = values[field] ?? null
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.entity_details_values_extracted",
    payload: {
      entityType: config.entityType,
      entityId,
      detailsType: config.detailsType,
      values: pickedValues,
      via: "automation",
    },
  })
}
