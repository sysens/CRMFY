import { emitEvent } from "../events"
import type {
  CancelReservationActionConfig,
  ReserveResourceActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
import { renderAutomationTemplate } from "./templates"
import {
  mergeAutomationDetails,
  recordAutomationRuntimeTimeline,
  upsertAutomationDetails,
} from "./automation-runtime-store"

const RESERVATION_ENTITY_TYPE = "automation_resource_reservation"

function reservationEntityId(resourceKey: string, reservationKey: string): string {
  return `${resourceKey}:${reservationKey}`
}

export async function handleReserveResourceAction(
  config: ReserveResourceActionConfig,
  { ctx, deal }: AutomationContext
) {
  // Bekor qilish roboti ham kalitsiz holatda bitim ID'sini qidiradi.
  const reservationKey = config.reservationKey ? renderAutomationTemplate(config.reservationKey, deal) : deal.id
  const resourceKey = renderAutomationTemplate(config.resourceKey, deal)
  const startsAt = new Date(Date.now() + config.startsInMinutes * 60_000)
  const endsAt = new Date(startsAt.getTime() + config.durationMinutes * 60_000)
  const note = config.noteTemplate ? renderAutomationTemplate(config.noteTemplate, deal) : null

  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: RESERVATION_ENTITY_TYPE,
    entityId: reservationEntityId(resourceKey, reservationKey),
    detailsType: "default",
    values: {
      resourceKey,
      reservationKey,
      status: "reserved",
      dealId: deal.id,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      durationMinutes: config.durationMinutes,
      note,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.resource_reserved",
    payload: { resourceKey, reservationKey, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
  })

  await emitEvent({
    name: "resource.reserved",
    workspaceId: ctx.workspaceId,
    entityType: "deal",
    entityId: deal.id,
    payload: { dealId: deal.id, resourceKey, reservationId: reservationKey, via: "automation" },
  })
}

export async function handleCancelReservationAction(
  config: CancelReservationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const reservationKey = config.reservationKey ? renderAutomationTemplate(config.reservationKey, deal) : deal.id
  const resourceKey = config.resourceKey ? renderAutomationTemplate(config.resourceKey, deal) : "default"
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: RESERVATION_ENTITY_TYPE,
    entityId: reservationEntityId(resourceKey, reservationKey),
    detailsType: "default",
    values: {
      reservationKey,
      resourceKey,
      status: "cancelled",
      cancelledAt: new Date().toISOString(),
      reason: config.reason ?? null,
      cancelledFromDealId: deal.id,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.resource_reservation_cancelled",
    payload: { resourceKey, reservationKey, reason: config.reason ?? null },
  })
}
