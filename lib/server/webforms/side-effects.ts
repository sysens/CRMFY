/**
 * Webform side-effects: response yo'lidan tashqari ishlaydigan operatsiyalar.
 *
 * Maqsad: webhook/submit response p95'ini past tutish uchun Pusher/Realtime/cache
 * invalidation/event emission ishlarini DB transaction'dan keyin AWAIT QILMAY,
 * background'da `Promise.allSettled` orqali bajaramiz.
 *
 * Eslatma: bu helper kelajakda outbox/queue pattern bilan almashtirilishi mumkin —
 * hozirgi vaziyatda eng minimal va ishonchli yechim.
 */

import { TimelineEntityType } from "@/lib/shared/prisma-enums"

import { invalidateDealCache } from "@/lib/server/cache"
import { emitEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"

type LeadPriority = "low" | "medium" | "high"

interface PublishWebformSideEffectsInput {
  workspaceId: string
  webformId: string
  webformName: string
  pipelineId: string
  stageId: string
  contactId: string
  leadId: string
  dealId: string
  leadName: string
  priority?: LeadPriority
  /** "submit" | "webhook" — manba turi (telemetry uchun). */
  source: "submit" | "webhook"
  /** Realtime/event lead.created uchun "Webform" yoki "Webhook" deb yuborish. */
  sourceLabel: "Webform" | "Webhook"
  /** Submit form ham `feedback_form.submitted` event'ini yuboradi. */
  emitFeedbackFormSubmitted?: boolean
}

/**
 * Bitta `await` qilinmaydigan side-effect pipeline'i:
 * 1. Cache invalidation
 * 2. Realtime: lead.created
 * 3. Realtime: deal.created
 * 4. Event: deal.created (queue'ga ham boradi)
 * 5. Event: feedback_form.submitted (faqat submit uchun)
 *
 * Hammasi `Promise.allSettled` orqali parallel ishlaydi. Birortasi xato bersa,
 * boshqalari to'xtamaydi va hech qachon HTTP javobiga ta'sir qilmaydi.
 */
export async function publishWebformSideEffects(input: PublishWebformSideEffectsInput): Promise<void> {
  const dealTitle = `${input.sourceLabel === "Webform" ? "Web-form" : "Webhook"}: ${input.leadName}`

  const tasks: Array<Promise<unknown>> = [
    invalidateDealCache(input.dealId, input.workspaceId),
    broadcastRealtime(input.workspaceId, {
      type: "lead.created",
      payload: {
        leadId: input.leadId,
        name: input.leadName,
        source: input.sourceLabel,
        priority: input.priority,
      },
    }),
    broadcastRealtime(input.workspaceId, {
      type: "deal.created",
      payload: {
        dealId: input.dealId,
        title: dealTitle,
        stageId: input.stageId,
        pipelineId: input.pipelineId,
      },
    }),
    emitEvent({
      name: "deal.created",
      workspaceId: input.workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: input.dealId,
      payload: {
        pipelineId: input.pipelineId,
        stageId: input.stageId,
        contactId: input.contactId,
        leadId: input.leadId,
        source: input.source,
        webformId: input.webformId,
        webformName: input.webformName,
      },
    }),
  ]

  if (input.emitFeedbackFormSubmitted) {
    tasks.push(
      emitEvent({
        name: "feedback_form.submitted",
        workspaceId: input.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: input.dealId,
        payload: {
          webformId: input.webformId,
          webformName: input.webformName,
          contactId: input.contactId,
          leadId: input.leadId,
          dealId: input.dealId,
          pipelineId: input.pipelineId,
          stageId: input.stageId,
          priority: input.priority,
        },
      })
    )
  }

  const results = await Promise.allSettled(tasks)
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")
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
}

/**
 * `publishWebformSideEffects` chaqirig'ini "fire-and-forget" tarzda ishga tushiradi.
 * Route uchun qulay wrapper: response oldida `void scheduleWebformSideEffects(...)`
 * deb yozish kifoya — Promise ushlanmagani uchun unhandled rejection bo'lmaydi.
 */
export function scheduleWebformSideEffects(input: PublishWebformSideEffectsInput): void {
  void publishWebformSideEffects(input).catch((error) => {
    logger.error(
      { err: error, webformId: input.webformId, workspaceId: input.workspaceId },
      "scheduleWebformSideEffects unexpected failure"
    )
  })
}
