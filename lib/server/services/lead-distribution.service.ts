/**
 * Lead distribution service — UNASSIGNED holatdagi lidlarni round-robin asosida
 * Operator rolidagi xodimlarga tarqatadi. Centralized inbox routing rejimida
 * ishlatiladi.
 *
 * Workspace-level config (Workspace.leadDistributionRoleName,
 * leadDistributionRequireOnline) asosida ishlaydi. Mavjud
 * `WorkspaceMember.lastAssignedAt` ustunidan foydalanib navbatchilik
 * (round-robin) tartibini ta'minlaydi.
 */

import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

export interface DistributeLeadResult {
  status: "assigned" | "no_members" | "no_online_members" | "lead_not_eligible" | "mode_off"
  assignedUserId?: string | null
  /** Lead.status to'liq yangilangandagi yangi qiymat (odatda "NEW"). */
  newStatus?: string | null
}

/**
 * Berilgan UNASSIGNED lid'ni Workspace settings'idagi rol bo'yicha
 * online operator'lardan biriga round-robin tarzida biriktiradi.
 *
 * Idempotent: lid allaqachon biriktirilgan bo'lsa, hech narsa qilmaydi.
 */
export async function distributeUnassignedLead(params: {
  workspaceId: string
  leadId: string
}): Promise<DistributeLeadResult> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: params.workspaceId },
    select: {
      inboxRoutingMode: true,
      leadDistributionRoleName: true,
      leadDistributionRequireOnline: true,
    },
  })

  if (workspace?.inboxRoutingMode !== "centralized") {
    return { status: "mode_off" }
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: params.leadId,
      workspaceId: params.workspaceId,
      deletedAt: null,
      status: "UNASSIGNED",
      ownerId: null,
    },
    select: { id: true, contactId: true },
  })
  if (!lead) {
    return { status: "lead_not_eligible" }
  }

  // Targeted rol bo'yicha xodimlarni navbat tartibida olamiz
  const roleName = workspace.leadDistributionRoleName?.trim() || "Operator"
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId: params.workspaceId,
      customRole: {
        is: {
          name: { equals: roleName, mode: "insensitive" },
        },
      },
    },
    select: {
      id: true,
      userId: true,
      lastAssignedAt: true,
      createdAt: true,
    },
    orderBy: [{ lastAssignedAt: "asc" }, { createdAt: "asc" }],
  })

  if (members.length === 0) {
    await logSkip(params.workspaceId, params.leadId, "no_members", roleName)
    return { status: "no_members" }
  }

  // Online filter
  let eligible = members
  if (workspace.leadDistributionRequireOnline) {
    const presences = await prisma.employeePresence.findMany({
      where: {
        workspaceId: params.workspaceId,
        status: "ONLINE",
        userId: { in: members.map((member) => member.userId) },
      },
      select: { userId: true },
    })
    const onlineIds = new Set(presences.map((p) => p.userId))
    eligible = members.filter((member) => onlineIds.has(member.userId))
  }

  const selected = eligible[0]
  if (!selected) {
    await logSkip(params.workspaceId, params.leadId, "no_online_members", roleName)
    return { status: "no_online_members" }
  }

  const assignedAt = new Date()

  await prisma.$transaction([
    prisma.lead.update({
      where: { id: lead.id, workspaceId: params.workspaceId },
      data: {
        ownerId: selected.userId,
        status: "NEW",
        updatedAt: assignedAt,
      },
    }),
    // Contact owner ham operator'ga o'tadi (agar contactId bo'lsa)
    ...(lead.contactId
      ? [
          prisma.contact.updateMany({
            where: { id: lead.contactId, workspaceId: params.workspaceId, ownerId: null },
            data: { ownerId: selected.userId },
          }),
        ]
      : []),
    // Shu lid bilan bog'liq barcha conversation'lar assignedUserId = operator
    prisma.conversation.updateMany({
      where: { workspaceId: params.workspaceId, leadId: lead.id },
      data: { assignedUserId: selected.userId },
    }),
    // Round-robin navbatchilik uchun member'ning lastAssignedAt'ini yangilaymiz
    prisma.workspaceMember.update({
      where: { id: selected.id },
      data: { lastAssignedAt: assignedAt },
    }),
  ])

  await recordTimelineEvent({
    workspaceId: params.workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: lead.id,
    type: "automation.lead_distributed",
    payload: {
      assignedUserId: selected.userId,
      roleName,
      requireOnline: workspace.leadDistributionRequireOnline,
      via: "centralized_inbox_routing",
    },
  })

  // Frontend real-time uchun event
  await emitEvent({
    name: "lead.owner_changed",
    workspaceId: params.workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: lead.id,
    payload: {
      ownerId: selected.userId,
      previousOwnerId: null,
      status: "NEW",
      previousStatus: "UNASSIGNED",
      via: "centralized_inbox_routing",
    },
  })

  logger.info(
    { workspaceId: params.workspaceId, leadId: lead.id, assignedUserId: selected.userId, roleName },
    "[lead-distribution] Lead distributed via round-robin"
  )

  return { status: "assigned", assignedUserId: selected.userId, newStatus: "NEW" }
}

async function logSkip(
  workspaceId: string,
  leadId: string,
  reason: "no_members" | "no_online_members",
  roleName: string
): Promise<void> {
  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: leadId,
    type: "automation.lead_distribution_skipped",
    payload: {
      reason,
      roleName,
      via: "centralized_inbox_routing",
    },
  })
  logger.warn(
    { workspaceId, leadId, reason, roleName },
    "[lead-distribution] Distribution skipped — lead remains UNASSIGNED"
  )
}
