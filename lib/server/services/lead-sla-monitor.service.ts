/**
 * Lead SLA monitor — Lead.status'ga asoslangan vaqt cheklamalarini kuzatadi.
 *
 * Robotlar:
 *   1. "Yangi lid" 2h SLA — lid "Yangi lid" ustunida 2 soatdan ko'p tursa, owner'ga
 *      va workspace admin'iga ogohlantirish yuboriladi.
 *   2. "Bog'lanib bo'lmadi" 168h auto-close — nomi shunday bosqichda lid 168h tursa,
 *      "Keraksiz" (JUNK) holatiga o'tkaziladi.
 *   3. "O'ylab ko'radi" / "O'ylab/maslahat" 480h auto-close — xuddi shunday.
 *
 * Vaqt lid bosqichga tushgan paytdan (statusChangedAt) sanaladi: kartani tahrirlash uni noldan boshlamaydi.
 *
 * Lead-based, automation system Deal-centric bo'lgani sabab alohida worker.
 * `workers/worker.ts` da setInterval orqali chaqiriladi.
 *
 * MUHIM: bu robotlar universal CRM uchun default O'CHIQ. Faqat Lead SLA yoqilgan
 * workspace'lar (WorkspaceAutomationSettings.leadSlaEnabled = true yoki null +
 * "education_consulting" sohasi) qayta ishlanadi — qarang:
 * lib/server/workspace-automation-settings.ts.
 */

import { loadLeadPipelines, type LeadPipeline } from "@/lib/server/automations/lead-runner"
import { emitEvent, emitLeadStatusChanged } from "@/lib/server/events"
import { findLeadColumnId } from "@/lib/server/lead-columns"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repository from "./lead-sla-monitor.repository"

const SLA_BREACH_DEDUPE_HOURS = 24 // bir lead uchun bir kunda bir marta SLA breach yoziladi

/** Bosqich ID'si har workspace'da har xil, shuning uchun nomidan taniladi (apostrofsiz solishtiriladi) */
const NO_CONTACT_STAGE_NAME = /\bboglanib bolmadi\b/
const THINKING_STAGE_NAME = /\boylab\b/

export interface LeadSlaConfig {
  /** Lead.status qiymatlari — "NEW" va voronkalardagi "Yangi lid" ustunlari. */
  statuses: string[]
  /** SLA chegarasi (soatlarda). 0 dan katta bo'lishi kerak. */
  thresholdHours: number
  /**
   * SLA breach holatida xabar kim oladi:
   *   - "owner" — lid egasi (Operator)
   *   - "workspace_admin" — barcha admin'lar
   *   - "both" — har ikkalasi
   */
  notify: "owner" | "workspace_admin" | "both"
  /** Notification matni — `{title}` (lead title) substitution mavjud. */
  title: string
  body: string
}

export interface LeadAutoMoveConfig {
  /** Lead.status — masalan custom "Bog'lanib bo'lmadi" yoki "Maslahat" stage ID'lari. */
  fromStatuses: string[]
  /** Boshqa stage'ga o'tkazish chegarasi (soatlarda). */
  thresholdHours: number
  /** Maqsadli stage ID — "Yopildi" yoki custom stage. */
  toStatus: string
  /** Timeline'da yoziladigan sabab. */
  reason: string
}

interface ProcessOutcome {
  slaBreaches: number
  autoMoved: number
}

export async function processLeadSlaMonitor(now: Date = new Date()): Promise<ProcessOutcome> {
  let slaBreaches = 0
  let autoMoved = 0

  // Faqat Lead SLA yoqilgan workspace'lar (opt-in). Boshqalarida lidlar avtomatik
  // yopilmaydi va SLA ogohlantirishlari yuborilmaydi.
  const workspaces = await repository.listLeadSlaWorkspaces()

  for (const workspace of workspaces) {
    const pipelines = await loadLeadPipelines(workspace.id)
    const newStatuses = new Set(["NEW"])
    for (const { stages } of pipelines) {
      const columnId = findLeadColumnId(stages, "NEW")
      if (columnId) newStatuses.add(columnId)
    }

    // Default SLA: 2 soat "Yangi lid" ustunida bo'lib qolgan lid uchun
    const newSlaConfig: LeadSlaConfig = {
      statuses: Array.from(newStatuses),
      thresholdHours: 2,
      notify: "both",
      title: "Lid kutib qolyabdi",
      body: "Yangi lid 2 soat ichida bog'lanmadi. Iltimos, tezroq aloqa qiling.",
    }

    slaBreaches += await processSlaForWorkspace(workspace.id, newSlaConfig, now)

    // Default auto-move: 168 soat "Bog'lanib bo'lmadi" → "JUNK" (Keraksiz)
    autoMoved += await processAutoMoveForWorkspace(
      workspace.id,
      {
        fromStatuses: findStageIdsByName(pipelines, NO_CONTACT_STAGE_NAME),
        thresholdHours: 168,
        toStatus: "JUNK",
        reason: "168 soat aloqaga chiqilmagani uchun avtomatik yopildi",
      },
      now
    )

    autoMoved += await processAutoMoveForWorkspace(
      workspace.id,
      {
        fromStatuses: findStageIdsByName(pipelines, THINKING_STAGE_NAME),
        thresholdHours: 480,
        toStatus: "JUNK",
        reason: "480 soat o'ylab javob bermagani uchun avtomatik yopildi",
      },
      now
    )
  }

  if (slaBreaches > 0 || autoMoved > 0) {
    logger.info({ slaBreaches, autoMoved }, "[lead-sla] processed")
  }
  return { slaBreaches, autoMoved }
}

function findStageIdsByName(pipelines: readonly LeadPipeline[], pattern: RegExp): string[] {
  return pipelines
    .flatMap(({ stages }) => stages)
    .filter((stage) => stage.isCustom && !stage.isConversion)
    .filter((stage) => pattern.test(stage.name.toLowerCase().replace(/['`ʻʼ‘’]/g, "")))
    .map((stage) => stage.id)
}

async function processSlaForWorkspace(
  workspaceId: string,
  config: LeadSlaConfig,
  now: Date
): Promise<number> {
  const threshold = new Date(now.getTime() - config.thresholdHours * 60 * 60 * 1000)
  const dedupeWindow = new Date(now.getTime() - SLA_BREACH_DEDUPE_HOURS * 60 * 60 * 1000)

  const leads = await repository.listLeadsPastThreshold({ workspaceId, statuses: config.statuses, threshold })

  let count = 0
  for (const lead of leads) {
    // Idempotency: oxirgi 24 soatda shu lid uchun SLA breach yozilganmi?
    const recentBreach = await repository.hasRecentLeadSlaBreach({
      workspaceId,
      leadId: lead.id,
      dedupeWindow,
    })
    if (recentBreach) continue

    const recipientIds = new Set<string>()
    if ((config.notify === "owner" || config.notify === "both") && lead.ownerId) {
      recipientIds.add(lead.ownerId)
    }
    if (config.notify === "workspace_admin" || config.notify === "both") {
      const adminUserIds = await repository.listWorkspaceAdminUserIds(workspaceId)
      for (const userId of adminUserIds) recipientIds.add(userId)
    }

    if (recipientIds.size === 0) continue

    const titleVar = lead.title?.trim() || "Yangi lid"
    const notificationBody = config.body.replace("{title}", titleVar)

    await repository.createLeadSlaNotifications({
      workspaceId,
      leadId: lead.id,
      userIds: Array.from(recipientIds),
      title: config.title,
      body: notificationBody,
      now,
    })

    await repository.createLeadSlaBreachTimelineEvent({
      workspaceId,
      leadId: lead.id,
      status: lead.status,
      thresholdHours: config.thresholdHours,
      recipients: Array.from(recipientIds),
    })

    await emitEvent({
      name: "lead.sla_breached",
      workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: lead.id,
      payload: {
        status: lead.status,
        thresholdHours: config.thresholdHours,
        ownerId: lead.ownerId,
      },
    })

    count += 1
  }

  return count
}

async function processAutoMoveForWorkspace(
  workspaceId: string,
  config: LeadAutoMoveConfig,
  now: Date
): Promise<number> {
  if (config.fromStatuses.length === 0) return 0
  const threshold = new Date(now.getTime() - config.thresholdHours * 60 * 60 * 1000)
  const leads = await repository.listLeadsPastThreshold({ workspaceId, statuses: config.fromStatuses, threshold })

  let count = 0
  for (const lead of leads) {
    const closed = await repository.autoCloseLead({
      workspaceId,
      leadId: lead.id,
      now,
      fromStatus: lead.status,
      toStatus: config.toStatus,
      thresholdHours: config.thresholdHours,
      reason: config.reason,
    })
    if (!closed) continue
    await emitLeadStatusChanged({
      workspaceId,
      leadId: lead.id,
      fromStatus: lead.status,
      toStatus: config.toStatus,
      actorUserId: null,
    })
    await broadcastRealtime(workspaceId, {
      type: "lead.updated",
      payload: {
        leadId: lead.id,
        status: config.toStatus,
        ownerId: lead.ownerId,
        previousStatus: lead.status,
        previousOwnerId: lead.ownerId,
        sourceTs: now.getTime(),
      },
    })

    if (lead.ownerId) {
      await repository.createLeadAutoClosedNotification({
        workspaceId,
        userId: lead.ownerId,
        leadId: lead.id,
        leadTitle: lead.title,
        reason: config.reason,
      }).catch(() => undefined)
    }

    count += 1
  }

  return count
}
