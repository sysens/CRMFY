import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { createNotifications } from "@/lib/server/notifications"
import { listLeadSlaEnabledWorkspaceIds } from "@/lib/server/workspace-automation-settings"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

export interface LeadSlaWorkspace {
  id: string
}

export interface LeadSlaLead {
  id: string
  ownerId: string | null
  title: string | null
  status: string
}

/** Bitta ishga tushishda bitta qoida bo'yicha qayta ishlanadigan lidlar chegarasi. */
const LEAD_SLA_BATCH_LIMIT = 500

/**
 * Faqat Lead SLA yoqilgan (opt-in yoki "education_consulting" default) workspace'lar.
 * Boshqa sohalardagi workspace'larda lidlar avtomatik yopilmaydi.
 */
export async function listLeadSlaWorkspaces(): Promise<LeadSlaWorkspace[]> {
  const workspaceIds = await listLeadSlaEnabledWorkspaceIds()
  return workspaceIds.map((id) => ({ id }))
}

/** Shu bosqichlarga `threshold`dan oldin tushgan lidlar. */
export function listLeadsPastThreshold(input: {
  workspaceId: string
  statuses: string[]
  threshold: Date
}): Promise<LeadSlaLead[]> {
  return prisma.lead.findMany({
    where: {
      workspaceId: input.workspaceId,
      deletedAt: null,
      status: { in: input.statuses },
      statusChangedAt: { lte: input.threshold },
    },
    select: {
      id: true,
      ownerId: true,
      title: true,
      status: true,
    },
    // Yangi buzilishlar birinchi: allaqachon ogohlantirilgan eskilari chegarani to'ldirib qo'ymasin
    orderBy: { statusChangedAt: "desc" },
    take: LEAD_SLA_BATCH_LIMIT,
  })
}

export async function hasRecentLeadSlaBreach(input: {
  workspaceId: string
  leadId: string
  dedupeWindow: Date
}): Promise<boolean> {
  const recentBreach = await prisma.timelineEvent.findFirst({
    where: {
      workspaceId: input.workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: input.leadId,
      type: "automation.lead_sla_breach",
      createdAt: { gte: input.dedupeWindow },
    },
    select: { id: true },
  })

  return Boolean(recentBreach)
}

export async function listWorkspaceAdminUserIds(workspaceId: string): Promise<string[]> {
  const admins = await prisma.workspaceMember.findMany({
    where: { workspaceId, role: "admin" },
    select: { userId: true },
    orderBy: { createdAt: "asc" },
  })

  return admins.map((admin) => admin.userId)
}

export function createLeadSlaNotifications(input: {
  workspaceId: string
  leadId: string
  userIds: string[]
  title: string
  body: string
  now: Date
}) {
  return createNotifications(
    input.userIds.map((userId) => ({
      workspaceId: input.workspaceId,
      userId,
      title: input.title,
      body: input.body,
      type: "AUTOMATION",
      link: `/leads?id=${input.leadId}`,
      dedupeKey: `lead_sla:${input.leadId}:${userId}:${Math.floor(input.now.getTime() / (24 * 3600 * 1000))}`,
    }))
  )
}

export function createLeadSlaBreachTimelineEvent(input: {
  workspaceId: string
  leadId: string
  status: string
  thresholdHours: number
  recipients: string[]
}) {
  return prisma.timelineEvent.create({
    data: {
      workspaceId: input.workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: input.leadId,
      type: "automation.lead_sla_breach",
      payloadJson: {
        status: input.status,
        thresholdHours: input.thresholdHours,
        recipients: input.recipients,
        via: "lead_sla_monitor",
      },
    },
  })
}

/** Ro'yxat olingandan keyin lid boshqa bosqichga o'tgan bo'lsa yopilmaydi (false) */
export async function autoCloseLead(input: {
  workspaceId: string
  leadId: string
  now: Date
  fromStatus: string
  toStatus: string
  thresholdHours: number
  reason: string
}): Promise<boolean> {
  return prisma.$transaction(async (tx: TransactionClient) => {
    const closed = await tx.lead.updateMany({
      where: { id: input.leadId, workspaceId: input.workspaceId, deletedAt: null, status: input.fromStatus },
      data: { status: input.toStatus, statusChangedAt: input.now, updatedAt: input.now },
    })
    if (closed.count === 0) return false

    await tx.timelineEvent.create({
      data: {
        workspaceId: input.workspaceId,
        entityType: TimelineEntityType.lead,
        entityId: input.leadId,
        type: "automation.lead_auto_closed",
        payloadJson: {
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          thresholdHours: input.thresholdHours,
          reason: input.reason,
          via: "lead_sla_monitor",
        },
      },
    })
    return true
  })
}

export function createLeadAutoClosedNotification(input: {
  workspaceId: string
  userId: string
  leadId: string
  leadTitle: string | null
  reason: string
}) {
  return createNotifications([
    {
      workspaceId: input.workspaceId,
      userId: input.userId,
      title: "Lid avtomatik yopildi",
      body: `"${input.leadTitle ?? "Lid"}" ${input.reason}`,
      type: "AUTOMATION",
      link: `/leads?id=${input.leadId}`,
      dedupeKey: `lead_auto_close:${input.leadId}`,
    },
  ])
}
