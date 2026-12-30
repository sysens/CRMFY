import type { InputJsonValue } from "@prisma/client/runtime/client"
import { prisma } from "../db"
import { recordTimelineEvent } from "../events"
import type { JsonObject } from "@/lib/shared/json"
import { upsertAutomationDetails } from "./automation-runtime-store"
import type { AutomationContext } from "./types"
import type {
  CreatePaymentLinkActionConfig,
  CreatePaymentResourceActionConfig,
  GetPaymentInformationActionConfig,
  ProcessAutoPaymentActionConfig,
} from "./schemas"
import {
  createPaymentLinkRecord,
  createPaymentResourceRecord,
  loadDealPaymentContext,
  renderPaymentDescription,
  resolveCurrency,
  toJsonObject,
} from "./payment-runtime"

const TIMELINE_ENTITY_DEAL = "deal"

export async function handleCreatePaymentLinkAction(
  config: CreatePaymentLinkActionConfig,
  { ctx, deal }: AutomationContext
) {
  if (!config.autoCreatePaymentLink && !config.sourceId) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: deal.id,
      type: "automation.payment_link_skipped",
      payload: { reason: "source_id_required", sourceType: config.sourceType, via: "automation" },
    })
    return
  }

  const { paymentLink, reused, publicUrl } = await createPaymentLinkRecord({
    workspaceId: ctx.workspaceId,
    deal,
    config,
  })

  // Keyingi robotlar (SMS, xabar) havolani {{runtime.paymentLink}} orqali mijozga yuboradi.
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: "automation_runtime",
    entityId: deal.id,
    detailsType: "payment_link",
    values: { paymentLink: publicUrl },
    updatedByUserId: deal.ownerId,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: reused ? "automation.payment_link_reused" : "automation.payment_link_created",
    payload: {
      paymentLinkId: paymentLink.id,
      sourceType: paymentLink.sourceType,
      sourceId: paymentLink.sourceId ?? null,
      amountCents: paymentLink.amountCents,
      currency: paymentLink.currency,
      publicUrl,
      via: "automation",
    },
  })
}

export async function handleProcessAutoPaymentAction(
  config: ProcessAutoPaymentActionConfig,
  { ctx, deal }: AutomationContext
) {
  const hasPaymentMethod = Boolean(config.paymentMethodToken)
  const provider = config.provider || "not_configured"
  const failureReason = hasPaymentMethod ? "provider_runtime_not_configured" : "payment_method_missing"
  const details = await loadDealPaymentContext(ctx.workspaceId, deal)
  const amountCents = config.amountCents > 0 ? config.amountCents : details?.valueCents ?? 0
  const currency = resolveCurrency(config, details)
  const payment = await prisma.crmPayment.create({
    data: {
      workspaceId: ctx.workspaceId,
      dealId: deal.id,
      contactId: deal.contactId ?? undefined,
      sourceType: "auto_payment",
      status: "failed",
      amountCents,
      currency,
      provider,
      failureReason,
      metadataJson: ({
        description: renderPaymentDescription(config.descriptionTemplate, deal),
        safeMode: true,
        via: "automation",
      } satisfies JsonObject) as InputJsonValue,
      createdByUserId: deal.ownerId ?? undefined,
    },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.auto_payment_failed",
    payload: {
      paymentId: payment.id,
      provider,
      amountCents: payment.amountCents,
      currency: payment.currency,
      reason: failureReason,
      via: "automation",
    },
  })
}

export async function handleCreatePaymentResourceAction(
  config: CreatePaymentResourceActionConfig,
  { ctx, deal }: AutomationContext
) {
  const resource = await createPaymentResourceRecord({
    workspaceId: ctx.workspaceId,
    deal,
    config,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.payment_resource_created",
    payload: {
      resourceId: resource.id,
      resourceType: resource.resourceType,
      amountCents: resource.amountCents,
      currency: resource.currency,
      via: "automation",
    },
  })
}

function pickPaymentFields(source: JsonObject, fields: string[]): JsonObject {
  if (fields.length === 0) return source
  const picked: JsonObject = {}
  for (const field of fields) {
    picked[field] = source[field] ?? null
  }
  return picked
}

export async function handleGetPaymentInformationAction(
  config: GetPaymentInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  if (!config.writeToTimeline) return

  const payment = await prisma.crmPayment.findFirst({
    where: {
      workspaceId: ctx.workspaceId,
      dealId: deal.id,
      ...(config.paymentId ? { id: config.paymentId } : {}),
      ...(config.paymentLinkId ? { paymentLinkId: config.paymentLinkId } : {}),
      ...(config.sourceType ? { sourceType: config.sourceType } : {}),
    },
    orderBy: { createdAt: "desc" },
  })
  const paymentLink = payment?.paymentLinkId
    ? null
    : await prisma.crmPaymentLink.findFirst({
        where: {
          workspaceId: ctx.workspaceId,
          dealId: deal.id,
          ...(config.paymentLinkId ? { id: config.paymentLinkId } : {}),
          ...(config.sourceType ? { sourceType: config.sourceType } : {}),
        },
        orderBy: { createdAt: "desc" },
      })

  const info: JsonObject = payment
    ? {
        paymentId: payment.id,
        paymentLinkId: payment.paymentLinkId ?? null,
        sourceType: payment.sourceType,
        sourceId: payment.sourceId ?? null,
        status: payment.status,
        amountCents: payment.amountCents,
        currency: payment.currency,
        provider: payment.provider ?? null,
        externalPaymentId: payment.externalPaymentId ?? null,
        failureReason: payment.failureReason ?? null,
        metadata: toJsonObject(payment.metadataJson ?? null),
      }
    : paymentLink
      ? {
          paymentLinkId: paymentLink.id,
          sourceType: paymentLink.sourceType,
          sourceId: paymentLink.sourceId ?? null,
          status: paymentLink.status,
          amountCents: paymentLink.amountCents,
          currency: paymentLink.currency,
          publicUrl: paymentLink.publicUrl ?? null,
          productsConfigured: Boolean(paymentLink.productsJson),
        }
      : { status: "not_found" }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.payment_information_extracted",
    payload: {
      values: pickPaymentFields(info, config.fields),
      via: "automation",
    },
  })
}
