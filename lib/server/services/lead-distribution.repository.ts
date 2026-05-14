import { prisma } from "@/lib/server/db"
import {
  isCallCenterDepartmentName,
  isDocumentsDepartmentName,
  isOperatorRoleName,
  isSalesDepartmentName,
  isSellerRoleName,
} from "@/lib/shared/business-rules"
import type { Prisma } from "@prisma/client"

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

const CALL_CENTER_UNIT_NAMES = ["Call Center", "CallCenter"] as const
const SALES_UNIT_NAMES = ["Sotuv", "Sotuv bo'limi", "Sales"] as const
const DOCUMENTS_UNIT_NAMES = ["Hujjat", "Hujjatlar", "Documents", "Document"] as const

function unitNameFilter(names: readonly string[]): Prisma.StringFilter {
  return { in: [...names], mode: "insensitive" }
}

function buildRoleFallbackFilters(roleName: string): Prisma.WorkspaceMemberWhereInput[] {
  if (isOperatorRoleName(roleName)) {
    return [
      { customRole: { is: { name: { contains: "operator", mode: "insensitive" } } } },
      { department: { is: { name: unitNameFilter(CALL_CENTER_UNIT_NAMES) } } },
      { orgUnit: { is: { name: unitNameFilter(CALL_CENTER_UNIT_NAMES), isActive: true } } },
    ]
  }

  if (isSellerRoleName(roleName)) {
    return [
      { customRole: { is: { name: { in: ["Sotuvchi", "Sales"], mode: "insensitive" } } } },
      { department: { is: { name: unitNameFilter(SALES_UNIT_NAMES) } } },
      { orgUnit: { is: { name: unitNameFilter(SALES_UNIT_NAMES), isActive: true } } },
    ]
  }

  if (isDocumentsDepartmentName(roleName) || isCallCenterDepartmentName(roleName) || isSalesDepartmentName(roleName)) {
    const unitNames = isCallCenterDepartmentName(roleName)
      ? CALL_CENTER_UNIT_NAMES
      : isSalesDepartmentName(roleName)
        ? SALES_UNIT_NAMES
        : DOCUMENTS_UNIT_NAMES

    return [
      { department: { is: { name: unitNameFilter(unitNames) } } },
      { orgUnit: { is: { name: unitNameFilter(unitNames), isActive: true } } },
    ]
  }

  return []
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
  const roleFilters: Prisma.WorkspaceMemberWhereInput[] = [
    {
      customRole: {
        is: {
          name: { equals: normalizedRoleName, mode: "insensitive" },
        },
      },
    },
    ...buildRoleFallbackFilters(normalizedRoleName),
  ]

  return prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      role: "custom",
      OR: roleFilters,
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
