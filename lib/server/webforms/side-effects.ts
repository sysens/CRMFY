/**
 * Webform side-effects: response yo'lidan tashqari ishlaydigan operatsiyalar.
 *
 * Maqsad: webhook/submit response p95'ini past tutish uchun Pusher/Realtime/cache
 * invalidation/event emission ishlarini DB transaction'dan keyin durable outbox
 * orqali bajaramiz. Route faqat outbox row yozadi; worker/cron shu pipeline'ni
 * ishga tushiradi.
 */

import { TimelineEntityType } from "@/lib/shared/prisma-enums"

import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import { emitEvent, emitEventOrThrow } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { distributeUnassignedLead } from "@/lib/server/services/lead-distribution.service"

export type LeadPriority = "low" | "medium" | "high"

export interface PublishWebformSideEffectsInput {
  workspaceId: string
  webformId: string
  webformName: string
  pipelineId: string
  stageId: string
  contactId: string
  leadId: string
  leadStatus?: string
  /** Faqat bitim voronkasiga ulangan formada bo'ladi */
  dealId?: string | null
  leadName: string
  priority?: LeadPriority
  /** "submit" | "webhook" — manba turi (telemetry uchun). */
  source: "submit" | "webhook"
  /** Realtime/event lead.created uchun "Webform" yoki "Webhook" deb yuborish. */
  sourceLabel: "Webform" | "Webhook"
  /** Submit form ham `feedback_form.submitted` event'ini yuboradi. */
  emitFeedbackFormSubmitted?: boolean
}

interface PublishWebformSideEffectsOptions {
  requireCriticalEvents?: boolean
}

/**
 * Bitta `await` qilinmaydigan side-effect pipeline'i:
 * 1. Cache invalidation
 * 2. Realtime: lead.created (bitim bo'lsa — deal.created ham)
 * 3. Event: lead.created (bitim bo'lsa — deal.created ham; queue'ga boradi)
 * 4. Event: feedback_form.submitted (faqat submit uchun)
 * 5. Egasiz lidni operatorlarga tarqatish
 *
 * Hammasi `Promise.allSettled` orqali parallel ishlaydi. Route response'i bu
 * helperni kutmaydi. Outbox processor esa critical event queue'ga yozilmasa,
 * row'ni retry qilish uchun xatoni yuqoriga chiqarishi mumkin.
 */
export async function publishWebformSideEffects(
  input: PublishWebformSideEffectsInput,
  options: PublishWebformSideEffectsOptions = {}
): Promise<void> {
  const { dealId } = input
  const emitCriticalEvent = options.requireCriticalEvents ? emitEventOrThrow : emitEvent

  const nonCriticalTasks: Array<Promise<void>> = [
    dealId
      ? invalidateDealCaches(input.workspaceId, [dealId], [input.pipelineId])
      : bumpDashboardCacheVersion(input.workspaceId),
    invalidateEntityCache("contacts", input.workspaceId),
    broadcastRealtime(input.workspaceId, {
      type: "lead.created",
      payload: {
        leadId: input.leadId,
        name: input.leadName,
        source: input.sourceLabel,
        priority: input.priority,
      },
    }),
  ]

  const criticalTasks: Array<Promise<void>> = [
    emitCriticalEvent({
      name: "lead.created",
      workspaceId: input.workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: input.leadId,
      payload: {
        leadId: input.leadId,
        source: input.source === "submit" ? "webform" : "webhook",
        status: input.leadStatus,
        contactId: input.contactId,
        webformId: input.webformId,
        webformName: input.webformName,
        actorUserId: null,
      },
    }),
  ]

  if (dealId) {
    nonCriticalTasks.push(
      broadcastRealtime(input.workspaceId, {
        type: "deal.created",
        payload: {
          dealId,
          title: `${input.sourceLabel === "Webform" ? "Web-form" : "Webhook"}: ${input.leadName}`,
          stageId: input.stageId,
          pipelineId: input.pipelineId,
        },
      })
    )
    criticalTasks.push(
      emitCriticalEvent({
        name: "deal.created",
        workspaceId: input.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: dealId,
        payload: {
          pipelineId: input.pipelineId,
          stageId: input.stageId,
          contactId: input.contactId,
          leadId: input.leadId,
          source: input.source,
          webformId: input.webformId,
          webformName: input.webformName,
        },
      })
    )
  }

  if (input.emitFeedbackFormSubmitted) {
    criticalTasks.push(
      emitCriticalEvent({
        name: "feedback_form.submitted",
        workspaceId: input.workspaceId,
        entityType: dealId ? TimelineEntityType.deal : TimelineEntityType.lead,
        entityId: dealId ?? input.leadId,
        payload: {
          webformId: input.webformId,
          webformName: input.webformName,
          contactId: input.contactId,
          leadId: input.leadId,
          ...(dealId ? { dealId } : {}),
          pipelineId: input.pipelineId,
          stageId: input.stageId,
          priority: input.priority,
        },
      })
    )
  }

  const [nonCriticalResults, criticalResults] = await Promise.all([
    Promise.allSettled(nonCriticalTasks),
    Promise.allSettled(criticalTasks),
  ])
  const failed = [...nonCriticalResults, ...criticalResults].filter(
    (r): r is PromiseRejectedResult => r.status === "rejected"
  )
  const criticalFailed = criticalResults.filter((r): r is PromiseRejectedResult => r.status === "rejected")

  if (failed.length > 0) {
    logger.error(
      {
        webformId: input.webformId,
        workspaceId: input.workspaceId,
        failedCount: failed.length,
        reasons: failed.map((f) => (f.reason instanceof Error ? f.reason.message : String(f.reason))),
      },
      "Webform side-effects partial failure"
    )
  }

  if (input.leadStatus === "UNASSIGNED") {
    try {
      await distributeUnassignedLead({ workspaceId: input.workspaceId, leadId: input.leadId })
    } catch (error) {
      logger.error(
        { err: error, workspaceId: input.workspaceId, leadId: input.leadId },
        "Webform lead distribution failed; lead stays UNASSIGNED"
      )
    }
  }

  if (options.requireCriticalEvents && criticalFailed.length > 0) {
    throw new Error(`Webform critical side-effects failed: ${criticalFailed.length}`)
  }
}

/**
 * `publishWebformSideEffects` chaqirig'ini fire-and-forget tarzda ishga tushiradi.
 * Legacy/manual callerlar uchun qoldirilgan; public webform route'lari durable
 * outbox orqali ishlaydi.
 */
export function scheduleWebformSideEffects(input: PublishWebformSideEffectsInput): void {
  void publishWebformSideEffects(input).catch((error) => {
    logger.error(
      { err: error, webformId: input.webformId, workspaceId: input.workspaceId },
      "scheduleWebformSideEffects unexpected failure"
    )
  })
}
