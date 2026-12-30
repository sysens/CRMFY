import { emitEvent, type AppEvent } from "@/lib/server/events"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

/** TimelineEntityType'da ariza va viza yo'q; iste'molchilar yozuv turini event nomidan aniqlaydi. */
const STATUS_CHANGED_EVENTS: Readonly<
  Record<string, { name: string; entityType: AppEvent["entityType"]; idKey: string }>
> = {
  lead: { name: "lead.status_changed", entityType: TimelineEntityType.lead, idKey: "leadId" },
  application: { name: "application.status_changed", entityType: TimelineEntityType.deal, idKey: "applicationId" },
  visa_application: { name: "visa.status_changed", entityType: TimelineEntityType.deal, idKey: "visaApplicationId" },
}

/** Yozuv statusi haqiqatan o'zgargan bo'lsa, robot, workflow va webhook'lar uchun event chiqaradi. */
export async function emitStatusChanged(input: {
  workspaceId: string
  entity: string
  entityId: string
  fromStatus: string | null
  toStatus: string
  actorUserId: string | null
  extra?: Record<string, unknown>
}): Promise<void> {
  const source = STATUS_CHANGED_EVENTS[input.entity]
  if (!source || !input.toStatus || input.fromStatus === input.toStatus) {
    return
  }

  await emitEvent({
    name: source.name,
    workspaceId: input.workspaceId,
    entityType: source.entityType,
    entityId: input.entityId,
    payload: {
      workspaceId: input.workspaceId,
      [source.idKey]: input.entityId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      actorUserId: input.actorUserId,
      ...input.extra,
    },
  })
}
