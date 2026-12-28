/**
 * Lead SLA monitor — Lead.status'ga asoslangan vaqt cheklamalarini kuzatadi.
 *
 * Robotlar:
 *   1. "Yangi lid" 2h SLA — Lead.status="NEW" da updatedAt > 2h bo'lsa, owner'ga
 *      va workspace admin'iga ogohlantirish yuboriladi.
 *   2. "Bog'lanib bo'lmadi" 168h auto-close — agar configure qilingan stage'da
 *      Lead 168h tursa, "Yopildi" status'iga o'tkaziladi.
 *   3. "O'ylab/maslahat" 480h auto-close — xuddi shunday.
 *
 * Lead-based, automation system Deal-centric bo'lgani sabab alohida worker.
 * `workers/worker.ts` da setInterval orqali chaqiriladi.
 *
 * MUHIM: bu robotlar universal CRM uchun default O'CHIQ. Faqat Lead SLA yoqilgan
 * workspace'lar (WorkspaceAutomationSettings.leadSlaEnabled = true yoki null +
 * "education_consulting" sohasi) qayta ishlanadi — qarang:
 * lib/server/workspace-automation-settings.ts.
 */

import { emitEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repository from "./lead-sla-monitor.repository"

const SLA_BREACH_DEDUPE_HOURS = 24 // bir lead uchun bir kunda bir marta SLA breach yoziladi

export interface LeadSlaConfig {
  /** Lead.status — masalan "NEW" (Yangi lid). */
  status: string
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
  /** Lead.status — masalan custom "Bog'lanib bo'lmadi" yoki "Maslahat" stage ID. */
  fromStatus: string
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
    // Default SLA: 2 soat "NEW" stage'da bo'lib qolgan lid uchun
    const newSlaConfig: LeadSlaConfig = {
      status: "NEW",
      thresholdHours: 2,
      notify: "both",
      title: "Lid kutib qolyabdi",
      body: "Yangi lid 2 soat ichida bog'lanmadi. Iltimos, tezroq aloqa qiling.",
    }

    slaBreaches += await processSlaForWorkspace(workspace.id, newSlaConfig, now)

    // Default auto-move: 168 soat "Bog'lanib bo'lmadi" → "JUNK" (Yopildi)
    // Bu shart bo'yicha workspace admin custom stage yaratgan bo'lishi mumkin.
    // Hozircha system stage'larda emas, custom stage'larda ham ishlashi mumkin.
    autoMoved += await processAutoMoveForWorkspace(
      workspace.id,
      {
        fromStatus: "NO_CONTACT",
        thresholdHours: 168,
        toStatus: "JUNK",
        reason: "168 soat aloqaga chiqilmagani uchun avtomatik yopildi",
      },
      now
    )

    autoMoved += await processAutoMoveForWorkspace(
      workspace.id,
      {
        fromStatus: "THINKING",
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

async function processSlaForWorkspace(
  workspaceId: string,
  config: LeadSlaConfig,
  now: Date
): Promise<number> {
  const threshold = new Date(now.getTime() - config.thresholdHours * 60 * 60 * 1000)
  const dedupeWindow = new Date(now.getTime() - SLA_BREACH_DEDUPE_HOURS * 60 * 60 * 1000)

  const leads = await repository.listLeadsPastSlaThreshold({
    workspaceId,
    status: config.status,
    threshold,
  })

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
      status: config.status,
      thresholdHours: config.thresholdHours,
      recipients: Array.from(recipientIds),
    })

    await emitEvent({
      name: "lead.sla_breached",
      workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: lead.id,
      payload: {
        status: config.status,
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
  const threshold = new Date(now.getTime() - config.thresholdHours * 60 * 60 * 1000)

  // Faqat updatedAt > threshold dan eski va status mos kelganlarni topamiz.
  const leads = await repository.listLeadsPastAutoMoveThreshold({
    workspaceId,
    fromStatus: config.fromStatus,
    threshold,
  })

  let count = 0
  for (const lead of leads) {
    await repository.autoCloseLead({
      workspaceId,
      leadId: lead.id,
      now,
      fromStatus: config.fromStatus,
      toStatus: config.toStatus,
      thresholdHours: config.thresholdHours,
      reason: config.reason,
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
