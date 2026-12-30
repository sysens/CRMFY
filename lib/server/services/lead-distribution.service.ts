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

import { emitEvent, emitLeadStatusChanged, recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repository from "./lead-distribution.repository"

export interface DistributeLeadResult {
  status: "assigned" | "no_members" | "no_online_members" | "lead_not_eligible" | "mode_off"
  assignedUserId?: string | null
  /** Lead.status to'liq yangilangandagi yangi qiymat (odatda "NEW"). */
  newStatus?: string | null
}

export interface DrainLeadDistributionResult {
  scanned: number
  assigned: number
  skipped: number
  stoppedReason: DistributeLeadResult["status"] | null
}

function isOperatorRoleName(roleName: string | null | undefined, expectedRoleName: string): boolean {
  return roleName?.trim().toLocaleLowerCase("en-US") === expectedRoleName.trim().toLocaleLowerCase("en-US")
}

export async function isEligibleLeadDistributionOwner(params: {
  workspaceId: string
  userId: string | null
  roleName?: string | null
}): Promise<boolean> {
  if (!params.userId) {
    return false
  }

  const userId = params.userId
  const workspace = await repository.findLeadDistributionWorkspace(params.workspaceId)
  const roleName = params.roleName?.trim() || workspace?.leadDistributionRoleName?.trim() || "Operator"
  const member = await repository.findLeadDistributionOwner(params.workspaceId, userId)

  if (!member) {
    return false
  }

  const hasOperatorRole =
    member.role === "custom" &&
    !member.user.isAdmin &&
    isOperatorRoleName(member.customRole?.name, roleName)
  if (!hasOperatorRole) {
    return false
  }

  if (workspace?.leadDistributionRequireOnline) {
    const onlineUserIds = await repository.listOnlineLeadDistributionUserIds(params.workspaceId, [userId])
    return onlineUserIds.includes(userId)
  }

  return true
}

export async function requeueLeadForDistribution(params: {
  workspaceId: string
  leadId: string
  reason: "invalid_owner" | "admin_owner" | "manual_repair"
}): Promise<void> {
  const requeuedAt = new Date()
  await repository.requeueLeadForDistribution({
    workspaceId: params.workspaceId,
    leadId: params.leadId,
    requeuedAt,
  })

  await recordTimelineEvent({
    workspaceId: params.workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: params.leadId,
    type: "automation.lead_distribution_requeued",
    payload: {
      reason: params.reason,
      status: "UNASSIGNED",
      via: "centralized_inbox_routing",
    },
  })

  await broadcastRealtime(params.workspaceId, {
    type: "lead.updated",
    payload: {
      leadId: params.leadId,
      ownerId: null,
      status: "UNASSIGNED",
      reason: params.reason,
      sourceTs: requeuedAt.getTime(),
    },
  })
}

/**
 * Berilgan UNASSIGNED lid'ni Workspace settings'idagi rol bo'yicha
 * online operator'lardan biriga round-robin tarzida biriktiradi.
 *
 * Idempotent: lid allaqachon biriktirilgan bo'lsa, hech narsa qilmaydi.
 *
 * `robot` — lid roboti o'z sozlamasi bilan chaqirganda: inbox rejimidan qat'i nazar,
 * istalgan ustundagi egasiz lid biriktiriladi.
 */
export async function distributeUnassignedLead(params: {
  workspaceId: string
  leadId: string
  robot?: { roleName: string; orgUnitId?: string; requireOnline: boolean }
}): Promise<DistributeLeadResult> {
  const { robot } = params
  const workspace = await repository.findLeadDistributionWorkspace(params.workspaceId)

  if (!robot && workspace?.inboxRoutingMode !== "centralized") {
    return { status: "mode_off" }
  }

  const lead = await repository.findUnassignedLeadForDistribution(
    params.workspaceId,
    params.leadId,
    Boolean(robot)
  )
  if (!lead) {
    return { status: "lead_not_eligible" }
  }

  // Targeted rol bo'yicha xodimlarni navbat tartibida olamiz
  const roleName = robot?.roleName ?? (workspace?.leadDistributionRoleName?.trim() || "Operator")
  const requireOnline = robot?.requireOnline ?? workspace?.leadDistributionRequireOnline ?? true
  const via = robot ? "automation" : "centralized_inbox_routing"
  const members = await repository.listLeadDistributionMembers(params.workspaceId, roleName, robot?.orgUnitId)

  if (members.length === 0) {
    await logSkip(params.workspaceId, params.leadId, "no_members", roleName)
    return { status: "no_members" }
  }

  // Online filter
  let eligible = members
  if (requireOnline) {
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
  const assignment = await repository.assignLeadToNextAvailableMember({
    workspaceId: params.workspaceId,
    leadId: lead.id,
    roleName,
    requireOnline,
    assignedAt,
    orgUnitId: robot?.orgUnitId,
    anyStatus: Boolean(robot),
  })

  if (!assignment) {
    return { status: "lead_not_eligible" }
  }

  const selectedMember = assignment.member

  await recordTimelineEvent({
    workspaceId: params.workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: lead.id,
    type: "automation.lead_distributed",
    payload: {
      assignedUserId: selectedMember.userId,
      roleName,
      requireOnline,
      via,
    },
  })

  await announceLeadOwner({
    workspaceId: params.workspaceId,
    leadId: lead.id,
    ownerId: selectedMember.userId,
    previousOwnerId: null,
    previousStatus: assignment.lead.status,
    status: assignment.status,
    via,
    assignedAt,
  })

  logger.info(
    { workspaceId: params.workspaceId, leadId: lead.id, assignedUserId: selectedMember.userId, roleName },
    "[lead-distribution] Lead distributed via round-robin"
  )

  return { status: "assigned", assignedUserId: selectedMember.userId, newStatus: assignment.status }
}

/** Lid robotining "mas'ul biriktirish" amali: aniq xodimga. Lid topilmasa null. */
export async function assignLeadToUser(params: {
  workspaceId: string
  leadId: string
  userId: string
}): Promise<{ previousOwnerId: string | null } | null> {
  const assignedAt = new Date()
  const change = await repository.assignLeadToUser({ ...params, assignedAt })
  if (!change) return null

  await announceLeadOwner({
    workspaceId: params.workspaceId,
    leadId: params.leadId,
    ownerId: params.userId,
    ...change,
    via: "automation",
    assignedAt,
  })
  return { previousOwnerId: change.previousOwnerId }
}

async function announceLeadOwner(input: {
  workspaceId: string
  leadId: string
  ownerId: string
  previousOwnerId: string | null
  status: string
  previousStatus: string
  via: string
  assignedAt: Date
}): Promise<void> {
  const { workspaceId, leadId, assignedAt, ...change } = input

  // Frontend real-time uchun event
  await emitEvent({
    name: "lead.owner_changed",
    workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: leadId,
    payload: change,
  })
  // Ustun robotlari shu hodisadan ishga tushadi (owner_changed navbatga tushmaydi).
  await emitLeadStatusChanged({
    workspaceId,
    leadId,
    fromStatus: change.previousStatus,
    toStatus: change.status,
    actorUserId: null,
  })

  await broadcastRealtime(workspaceId, {
    type: "lead.updated",
    payload: { leadId, ...change, sourceTs: assignedAt.getTime() },
  })
}

export async function drainUnassignedLeads(params: {
  workspaceId: string
  limit?: number
  source?: "presence_online" | "worker_interval" | "manual_repair" | "automation"
}): Promise<DrainLeadDistributionResult> {
  const limit = params.limit ?? 50
  const leadIds = await repository.listUnassignedLeadIdsForDistribution(params.workspaceId, limit)
  let assigned = 0
  let skipped = 0
  let stoppedReason: DistributeLeadResult["status"] | null = null

  for (const leadId of leadIds) {
    const result = await distributeUnassignedLead({
      workspaceId: params.workspaceId,
      leadId,
    })

    if (result.status === "assigned") {
      assigned += 1
      continue
    }

    skipped += 1
    if (result.status === "no_members" || result.status === "no_online_members" || result.status === "mode_off") {
      stoppedReason = result.status
      break
    }
  }

  if (assigned > 0 || skipped > 0) {
    logger.info(
      {
        workspaceId: params.workspaceId,
        source: params.source ?? "automation",
        scanned: leadIds.length,
        assigned,
        skipped,
        stoppedReason,
      },
      "[lead-distribution] Backlog drain completed"
    )
  }

  return {
    scanned: leadIds.length,
    assigned,
    skipped,
    stoppedReason,
  }
}

export async function drainAllCentralizedUnassignedLeads(params: {
  workspaceLimit?: number
  leadLimitPerWorkspace?: number
  source?: "worker_interval" | "manual_repair"
} = {}): Promise<{ workspaces: number; assigned: number; skipped: number }> {
  const workspaceIds = await repository.listCentralizedWorkspaceIds(params.workspaceLimit ?? 100)
  let assigned = 0
  let skipped = 0

  for (const workspaceId of workspaceIds) {
    const result = await drainUnassignedLeads({
      workspaceId,
      limit: params.leadLimitPerWorkspace ?? 50,
      source: params.source ?? "worker_interval",
    })
    assigned += result.assigned
    skipped += result.skipped
  }

  return {
    workspaces: workspaceIds.length,
    assigned,
    skipped,
  }
}

async function logSkip(
  workspaceId: string,
  leadId: string,
  reason: "no_members" | "no_online_members",
  roleName: string
): Promise<void> {
  logger.warn(
    { workspaceId, leadId, reason, roleName },
    "[lead-distribution] Distribution skipped — lead remains UNASSIGNED"
  )
}
