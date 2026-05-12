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
 */

import { prisma } from "@/lib/server/db"
import { emitEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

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

  // Workspace-larni topamiz. Har bir workspace o'z SLA konfiguratsiyasiga ega
  // bo'lishi mumkin (kelajakda — hozircha defaults).
  const workspaces = await prisma.workspace.findMany({
    select: { id: true, inboxRoutingMode: true },
  })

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

  const leads = await prisma.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: config.status,
      updatedAt: { lte: threshold },
    },
    select: {
      id: true,
      ownerId: true,
      title: true,
      updatedAt: true,
    },
  })

  let count = 0
  for (const lead of leads) {
    // Idempotency: oxirgi 24 soatda shu lid uchun SLA breach yozilganmi?
    const recentBreach = await prisma.timelineEvent.findFirst({
      where: {
        workspaceId,
        entityType: "lead",
        entityId: lead.id,
        type: "automation.lead_sla_breach",
        createdAt: { gte: dedupeWindow },
      },
      select: { id: true },
    })
    if (recentBreach) continue

    const recipientIds = new Set<string>()
    if ((config.notify === "owner" || config.notify === "both") && lead.ownerId) {
      recipientIds.add(lead.ownerId)
    }
    if (config.notify === "workspace_admin" || config.notify === "both") {
      const admins = await prisma.workspaceMember.findMany({
        where: { workspaceId, role: "admin" },
        select: { userId: true },
      })
      for (const admin of admins) recipientIds.add(admin.userId)
    }

    if (recipientIds.size === 0) continue

    const titleVar = lead.title?.trim() || "Yangi lid"
    const notificationBody = config.body.replace("{title}", titleVar)

    await prisma.notification.createMany({
      data: Array.from(recipientIds).map((userId) => ({
        workspaceId,
        userId,
        title: config.title,
        body: notificationBody,
        type: "AUTOMATION",
        link: `/leads?id=${lead.id}`,
        dedupeKey: `lead_sla:${lead.id}:${userId}:${Math.floor(now.getTime() / (24 * 3600 * 1000))}`,
      })),
      skipDuplicates: true,
    })

    await prisma.timelineEvent.create({
      data: {
        workspaceId,
        entityType: "lead",
        entityId: lead.id,
        type: "automation.lead_sla_breach",
        payloadJson: {
          status: config.status,
          thresholdHours: config.thresholdHours,
          recipients: Array.from(recipientIds),
          via: "lead_sla_monitor",
        },
      },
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
  const leads = await prisma.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: config.fromStatus,
      updatedAt: { lte: threshold },
    },
    select: { id: true, ownerId: true, title: true },
  })

  let count = 0
  for (const lead of leads) {
    await prisma.$transaction([
      prisma.lead.update({
        where: { id: lead.id, workspaceId },
        data: { status: config.toStatus, updatedAt: now },
      }),
      prisma.timelineEvent.create({
        data: {
          workspaceId,
          entityType: "lead",
          entityId: lead.id,
          type: "automation.lead_auto_closed",
          payloadJson: {
            fromStatus: config.fromStatus,
            toStatus: config.toStatus,
            thresholdHours: config.thresholdHours,
            reason: config.reason,
            via: "lead_sla_monitor",
          },
        },
      }),
    ])

    if (lead.ownerId) {
      await prisma.notification.create({
        data: {
          workspaceId,
          userId: lead.ownerId,
          title: "Lid avtomatik yopildi",
          body: `"${lead.title ?? "Lid"}" ${config.reason}`,
          type: "AUTOMATION",
          link: `/leads?id=${lead.id}`,
          dedupeKey: `lead_auto_close:${lead.id}`,
        },
      }).catch(() => undefined)
    }

    count += 1
  }

  return count
}
