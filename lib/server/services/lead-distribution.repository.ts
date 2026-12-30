import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { presenceOnlineSince } from "@/lib/server/services/presence/presence.types"

export interface LeadDistributionWorkspace {
  inboxRoutingMode: string | null
  leadDistributionRoleName: string | null
  leadDistributionRequireOnline: boolean
}

export interface LeadDistributionLead {
  id: string
  contactId: string | null
  status: string
}

export interface LeadDistributionMember {
  id: string
  userId: string
  lastAssignedAt: Date | null
  createdAt: Date
}

export interface LeadDistributionAssignmentResult {
  /** Biriktirishdan oldingi holat */
  lead: LeadDistributionLead
  member: LeadDistributionMember
  /** Lidning yangi holati */
  status: string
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
  leadId: string,
  anyStatus = false
): Promise<LeadDistributionLead | null> {
  return prisma.lead.findFirst({
    where: {
      id: leadId,
      workspaceId,
      deletedAt: null,
      ...(anyStatus ? {} : { status: "UNASSIGNED" }),
      ownerId: null,
    },
    select: { id: true, contactId: true, status: true },
  })
}

export function listLeadDistributionMembers(
  workspaceId: string,
  roleName: string,
  orgUnitId?: string
): Promise<LeadDistributionMember[]> {
  const normalizedRoleName = roleName.trim()

  return prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      ...(orgUnitId ? { orgUnitId } : {}),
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
      updatedAt: { gte: presenceOnlineSince(new Date()) },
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
  orgUnitId?: string
  /** Egasiz lid qaysi ustunda bo'lsa ham mos keladi */
  anyStatus?: boolean
}): Promise<LeadDistributionAssignmentResult | null> {
  const orgUnitId = input.orgUnitId ?? null
  return prisma.$transaction(async (tx) => {
    const lead = await tx.$queryRaw<LeadDistributionLead[]>`
      SELECT "id", "contactId", "status"
      FROM "Lead"
      WHERE "id" = ${input.leadId}
        AND "workspaceId" = ${input.workspaceId}
        AND "deletedAt" IS NULL
        AND (${input.anyStatus ?? false}::boolean OR "status" = 'UNASSIGNED')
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
            AND ep."updatedAt" >= (${presenceOnlineSince(input.assignedAt).toISOString()}::timestamptz AT TIME ZONE 'UTC')
          WHERE wm."workspaceId" = ${input.workspaceId}
            AND wm."role" = 'custom'
            AND u."isAdmin" = false
            AND lower(cr."name") = lower(${input.roleName})
            AND (${orgUnitId}::text IS NULL OR wm."orgUnitId" = ${orgUnitId}::text)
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
            AND (${orgUnitId}::text IS NULL OR wm."orgUnitId" = ${orgUnitId}::text)
          ORDER BY wm."lastAssignedAt" ASC NULLS FIRST, wm."createdAt" ASC, wm."id" ASC
          FOR UPDATE OF wm SKIP LOCKED
          LIMIT 1
        `

    const selectedMember = lockedMembers[0] ?? null
    if (!selectedMember) {
      return null
    }

    const status = await setLeadOwner(tx, {
      workspaceId: input.workspaceId,
      lead: lockedLead,
      userId: selectedMember.userId,
      assignedAt: input.assignedAt,
    })

    await tx.workspaceMember.update({
      where: { id: selectedMember.id },
      data: { lastAssignedAt: input.assignedAt },
    })

    return {
      lead: lockedLead,
      member: selectedMember,
      status,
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

/** Navbatsiz, aniq xodimga biriktirish ("mas'ul biriktirish" roboti). Lid topilmasa null. */
export async function assignLeadToUser(input: {
  workspaceId: string
  leadId: string
  userId: string
  assignedAt: Date
}): Promise<{ previousOwnerId: string | null; previousStatus: string; status: string } | null> {
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({
      where: { id: input.leadId, workspaceId: input.workspaceId, deletedAt: null },
      select: { id: true, contactId: true, status: true, ownerId: true },
    })
    if (!lead) return null
    const status = await setLeadOwner(tx, { ...input, lead })
    return { previousOwnerId: lead.ownerId, previousStatus: lead.status, status }
  })
}

/** Lid, kontakt va suhbat mas'ulini birga yozadi. UNASSIGNED ustunini xodim ko'rmaydi, shuning uchun lid NEW'ga o'tadi. */
async function setLeadOwner(
  tx: TransactionClient,
  input: { workspaceId: string; lead: LeadDistributionLead; userId: string; assignedAt: Date }
): Promise<string> {
  const isUnassigned = input.lead.status === "UNASSIGNED"
  const member = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: input.workspaceId, userId: input.userId } },
    select: { orgUnitId: true },
  })
  // Bo'limsiz xodimda ham avvalgi mas'ulning bo'limi qolmaydi: qo'lda biriktirilgandagi kabi ildiz bo'linma yoziladi
  const orgUnitId =
    member?.orgUnitId ??
    (
      await tx.orgUnit.findFirst({
        where: { workspaceId: input.workspaceId, type: "ROOT" },
        select: { id: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      })
    )?.id

  await tx.lead.update({
    where: { id: input.lead.id, workspaceId: input.workspaceId },
    data: {
      ownerId: input.userId,
      ...(orgUnitId ? { orgUnitId } : {}),
      ...(isUnassigned ? { status: "NEW", statusChangedAt: input.assignedAt } : {}),
      updatedAt: input.assignedAt,
    },
  })

  await assignLeadLinksToOwner(
    {
      workspaceId: input.workspaceId,
      leadId: input.lead.id,
      contactId: input.lead.contactId,
      userId: input.userId,
    },
    tx
  )

  return isUnassigned ? "NEW" : input.lead.status
}

/** Lid biriktirilgan xodim uning egasiz kontaktini va suhbatlarini ham ko'rishi kerak */
export async function assignLeadLinksToOwner(
  input: { workspaceId: string; leadId: string; contactId: string | null; userId: string },
  db: Pick<TransactionClient, "contact" | "conversation"> = prisma
): Promise<void> {
  if (input.contactId) {
    await db.contact.updateMany({
      where: { id: input.contactId, workspaceId: input.workspaceId, ownerId: null },
      data: { ownerId: input.userId },
    })
  }

  await db.conversation.updateMany({
    where: { workspaceId: input.workspaceId, leadId: input.leadId },
    data: { assignedUserId: input.userId },
  })
}
