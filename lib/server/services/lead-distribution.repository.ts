import { prisma } from "@/lib/server/db"

export interface LeadDistributionWorkspace {
  inboxRoutingMode: string | null
  leadDistributionRoleName: string | null
  leadDistributionRequireOnline: boolean
}

export interface LeadDistributionLead {
  id: string
  contactId: string | null
}

export interface LeadDistributionMember {
  id: string
  userId: string
  lastAssignedAt: Date | null
  createdAt: Date
}

export interface LeadDistributionAssignmentResult {
  lead: LeadDistributionLead
  member: LeadDistributionMember
}

export interface LeadDistributionOwner {
  userId: string
  role: string
  user: {
    isAdmin: boolean
  }
  customRole: {
    name: string
  } | null
}

export function findLeadDistributionWorkspace(
  workspaceId: string
): Promise<LeadDistributionWorkspace | null> {
  return prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      inboxRoutingMode: true,
      leadDistributionRoleName: true,
      leadDistributionRequireOnline: true,
    },
  })
}

export function findUnassignedLeadForDistribution(
  workspaceId: string,
  leadId: string
): Promise<LeadDistributionLead | null> {
  return prisma.lead.findFirst({
    where: {
      id: leadId,
      workspaceId,
      deletedAt: null,
      status: "UNASSIGNED",
      ownerId: null,
    },
    select: { id: true, contactId: true },
  })
}

export function listLeadDistributionMembers(
  workspaceId: string,
  roleName: string
): Promise<LeadDistributionMember[]> {
  const normalizedRoleName = roleName.trim()

  return prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      role: "custom",
      customRole: {
        is: {
          name: { equals: normalizedRoleName, mode: "insensitive" },
        },
      },
      user: {
        is: {
          isAdmin: false,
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
}

export async function listOnlineLeadDistributionUserIds(
  workspaceId: string,
  userIds: string[]
): Promise<string[]> {
  const presences = await prisma.employeePresence.findMany({
    where: {
      workspaceId,
      status: "ONLINE",
      userId: { in: userIds },
    },
    select: { userId: true },
  })

  return presences.map((presence) => presence.userId)
}

export async function assignLeadToNextAvailableMember(input: {
  workspaceId: string
  leadId: string
  roleName: string
  requireOnline: boolean
  assignedAt: Date
}): Promise<LeadDistributionAssignmentResult | null> {
  return prisma.$transaction(async (tx) => {
    const lead = await tx.$queryRaw<LeadDistributionLead[]>`
      SELECT "id", "contactId"
      FROM "Lead"
      WHERE "id" = ${input.leadId}
        AND "workspaceId" = ${input.workspaceId}
        AND "deletedAt" IS NULL
        AND "status" = 'UNASSIGNED'
        AND "ownerId" IS NULL
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `
    const lockedLead = lead[0] ?? null
    if (!lockedLead) {
      return null
    }

    const lockedMembers = input.requireOnline
      ? await tx.$queryRaw<LeadDistributionMember[]>`
          SELECT wm."id", wm."userId", wm."lastAssignedAt", wm."createdAt"
          FROM "WorkspaceMember" wm
          INNER JOIN "User" u ON u."id" = wm."userId"
          INNER JOIN "CustomRole" cr ON cr."workspaceId" = wm."workspaceId"
            AND cr."id" = wm."customRoleId"
          INNER JOIN "EmployeePresence" ep ON ep."workspaceId" = wm."workspaceId"
            AND ep."userId" = wm."userId"
            AND ep."status" = 'ONLINE'
          WHERE wm."workspaceId" = ${input.workspaceId}
            AND wm."role" = 'custom'
            AND u."isAdmin" = false
            AND lower(cr."name") = lower(${input.roleName})
          ORDER BY wm."lastAssignedAt" ASC NULLS FIRST, wm."createdAt" ASC, wm."id" ASC
          FOR UPDATE OF wm SKIP LOCKED
          LIMIT 1
        `
      : await tx.$queryRaw<LeadDistributionMember[]>`
          SELECT wm."id", wm."userId", wm."lastAssignedAt", wm."createdAt"
          FROM "WorkspaceMember" wm
          INNER JOIN "User" u ON u."id" = wm."userId"
          INNER JOIN "CustomRole" cr ON cr."workspaceId" = wm."workspaceId"
            AND cr."id" = wm."customRoleId"
          WHERE wm."workspaceId" = ${input.workspaceId}
            AND wm."role" = 'custom'
            AND u."isAdmin" = false
            AND lower(cr."name") = lower(${input.roleName})
          ORDER BY wm."lastAssignedAt" ASC NULLS FIRST, wm."createdAt" ASC, wm."id" ASC
          FOR UPDATE OF wm SKIP LOCKED
          LIMIT 1
        `

    const selectedMember = lockedMembers[0] ?? null
    if (!selectedMember) {
      return null
    }

    await tx.lead.update({
      where: { id: lockedLead.id, workspaceId: input.workspaceId },
      data: {
        ownerId: selectedMember.userId,
        status: "NEW",
        statusChangedAt: input.assignedAt,
        updatedAt: input.assignedAt,
      },
    })

    if (lockedLead.contactId) {
      await tx.contact.updateMany({
        where: {
          id: lockedLead.contactId,
          workspaceId: input.workspaceId,
          ownerId: null,
        },
        data: { ownerId: selectedMember.userId },
      })
    }

    await tx.conversation.updateMany({
      where: { workspaceId: input.workspaceId, leadId: lockedLead.id },
      data: { assignedUserId: selectedMember.userId },
    })

    await tx.workspaceMember.update({
      where: { id: selectedMember.id },
      data: { lastAssignedAt: input.assignedAt },
    })

    return {
      lead: lockedLead,
      member: selectedMember,
    }
  })
}

export async function findLeadDistributionOwner(
  workspaceId: string,
  userId: string
): Promise<LeadDistributionOwner | null> {
  return prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId,
      },
    },
    select: {
      userId: true,
      role: true,
      user: {
        select: {
          isAdmin: true,
        },
      },
      customRole: {
        select: {
          name: true,
        },
      },
    },
  })
}

export async function requeueLeadForDistribution(input: {
  workspaceId: string
  leadId: string
  requeuedAt: Date
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.lead.updateMany({
      where: {
        id: input.leadId,
        workspaceId: input.workspaceId,
        deletedAt: null,
      },
      data: {
        ownerId: null,
        status: "UNASSIGNED",
        statusChangedAt: input.requeuedAt,
        updatedAt: input.requeuedAt,
      },
    })

    await tx.conversation.updateMany({
      where: {
        workspaceId: input.workspaceId,
        leadId: input.leadId,
      },
      data: {
        assignedUserId: null,
      },
    })
  })
}

export async function listUnassignedLeadIdsForDistribution(
  workspaceId: string,
  limit: number
): Promise<string[]> {
  const leads = await prisma.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: "UNASSIGNED",
      ownerId: null,
    },
    select: { id: true },
    orderBy: [{ statusChangedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: Math.max(1, Math.min(limit, 200)),
  })

  return leads.map((lead) => lead.id)
}

export async function listCentralizedWorkspaceIds(limit: number): Promise<string[]> {
  const workspaces = await prisma.workspace.findMany({
    where: {
      inboxRoutingMode: "centralized",
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: Math.max(1, Math.min(limit, 200)),
  })

  return workspaces.map((workspace) => workspace.id)
}

export async function assignLeadToMember(input: {
  workspaceId: string
  lead: LeadDistributionLead
  member: LeadDistributionMember
  assignedAt: Date
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: input.lead.id, workspaceId: input.workspaceId },
      data: {
        ownerId: input.member.userId,
        status: "NEW",
        statusChangedAt: input.assignedAt,
        updatedAt: input.assignedAt,
      },
    })

    if (input.lead.contactId) {
      await tx.contact.updateMany({
        where: {
          id: input.lead.contactId,
          workspaceId: input.workspaceId,
          ownerId: null,
        },
        data: { ownerId: input.member.userId },
      })
    }

    await tx.conversation.updateMany({
      where: { workspaceId: input.workspaceId, leadId: input.lead.id },
      data: { assignedUserId: input.member.userId },
    })

    await tx.workspaceMember.update({
      where: { id: input.member.id },
      data: { lastAssignedAt: input.assignedAt },
    })
  })
}
