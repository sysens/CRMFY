import { prisma } from "@/lib/server/db"
import { listLeadSlaEnabledWorkspaceIds } from "@/lib/server/workspace-automation-settings"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

export interface LeadSlaWorkspace {
  id: string
}

export interface LeadSlaLead {
  id: string
  ownerId: string | null
  title: string | null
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

export function listLeadsPastSlaThreshold(input: {
  workspaceId: string
  status: string
  threshold: Date
}): Promise<LeadSlaLead[]> {
  return prisma.lead.findMany({
    where: {
      workspaceId: input.workspaceId,
      deletedAt: null,
      status: input.status,
      updatedAt: { lte: input.threshold },
    },
    select: {
      id: true,
      ownerId: true,
      title: true,
    },
    orderBy: { updatedAt: "asc" },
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
  return prisma.notification.createMany({
    data: input.userIds.map((userId) => ({
      workspaceId: input.workspaceId,
      userId,
      title: input.title,
      body: input.body,
      type: "AUTOMATION",
      link: `/leads?id=${input.leadId}`,
      dedupeKey: `lead_sla:${input.leadId}:${userId}:${Math.floor(input.now.getTime() / (24 * 3600 * 1000))}`,
    })),
    skipDuplicates: true,
  })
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

export function listLeadsPastAutoMoveThreshold(input: {
  workspaceId: string
  fromStatus: string
  threshold: Date
}): Promise<LeadSlaLead[]> {
  return prisma.lead.findMany({
    where: {
      workspaceId: input.workspaceId,
      deletedAt: null,
      status: input.fromStatus,
      updatedAt: { lte: input.threshold },
    },
    select: { id: true, ownerId: true, title: true },
    orderBy: { updatedAt: "asc" },
    take: LEAD_SLA_BATCH_LIMIT,
  })
}

export async function autoCloseLead(input: {
  workspaceId: string
  leadId: string
  now: Date
  fromStatus: string
  toStatus: string
  thresholdHours: number
  reason: string
}): Promise<void> {
  await prisma.$transaction([
    prisma.lead.update({
      where: { id: input.leadId, workspaceId: input.workspaceId },
      data: { status: input.toStatus, statusChangedAt: input.now, updatedAt: input.now },
    }),
    prisma.timelineEvent.create({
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
    }),
  ])
}

export function createLeadAutoClosedNotification(input: {
  workspaceId: string
  userId: string
  leadId: string
  leadTitle: string | null
  reason: string
}) {
  return prisma.notification.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      title: "Lid avtomatik yopildi",
      body: `"${input.leadTitle ?? "Lid"}" ${input.reason}`,
      type: "AUTOMATION",
      link: `/leads?id=${input.leadId}`,
      dedupeKey: `lead_auto_close:${input.leadId}`,
    },
  })
}
