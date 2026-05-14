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
  return prisma.workspaceMember.findMany({
    where: {
      workspaceId,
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
