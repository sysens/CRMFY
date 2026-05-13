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

import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repository from "./lead-distribution.repository"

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
  const workspace = await repository.findLeadDistributionWorkspace(params.workspaceId)

  if (workspace?.inboxRoutingMode !== "centralized") {
    return { status: "mode_off" }
  }

  const lead = await repository.findUnassignedLeadForDistribution(
    params.workspaceId,
    params.leadId
  )
  if (!lead) {
    return { status: "lead_not_eligible" }
  }

  // Targeted rol bo'yicha xodimlarni navbat tartibida olamiz
  const roleName = workspace.leadDistributionRoleName?.trim() || "Operator"
  const members = await repository.listLeadDistributionMembers(params.workspaceId, roleName)

  if (members.length === 0) {
    await logSkip(params.workspaceId, params.leadId, "no_members", roleName)
    return { status: "no_members" }
  }

  // Online filter
  let eligible = members
  if (workspace.leadDistributionRequireOnline) {
    const onlineUserIds = await repository.listOnlineLeadDistributionUserIds(
      params.workspaceId,
      members.map((member) => member.userId)
    )
    const onlineIds = new Set(onlineUserIds)
    eligible = members.filter((member) => onlineIds.has(member.userId))
  }

  const selected = eligible[0]
  if (!selected) {
    await logSkip(params.workspaceId, params.leadId, "no_online_members", roleName)
    return { status: "no_online_members" }
  }

  const assignedAt = new Date()

  await repository.assignLeadToMember({
    workspaceId: params.workspaceId,
    lead,
    member: selected,
    assignedAt,
  })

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
