import { prisma } from "@/lib/server/db"
import { type DealWhereClause, type TargetStats } from "./types"

export async function fetchTargetStats(
  workspaceId: string,
  period: string,
  start: Date,
  end: Date,
  now: Date,
  periodWonValueCents: number,
  baseWhere: DealWhereClause
): Promise<TargetStats | null> {
  const target = await prisma.salesTarget.findFirst({
    where: {
      workspaceId,
      ...(period !== "all"
        ? {
            OR: [
              { startDate: { lte: end }, endDate: { gte: start } },
              { startDate: { lte: now }, endDate: { gte: now } },
            ],
          }
        : {
            startDate: { lte: now },
            endDate: { gte: now },
          }),
    },
    orderBy: { createdAt: "desc" },
  })

  if (!target) return null

  const closedAtWindow = { closedAt: { gte: target.startDate, lte: target.endDate } }
  const scopedWonWhere = { ...baseWhere, ...closedAtWindow, status: "won" }
  const memberWhere: { workspaceId: string; userId?: string; branchId?: string } = { workspaceId }
  if (typeof baseWhere.ownerId === "string") memberWhere.userId = baseWhere.ownerId
  if (typeof baseWhere.branchId === "string") memberWhere.branchId = baseWhere.branchId

  const [members, deals, userTargets] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: memberWhere,
      select: {
        userId: true,
        role: true,
        customRole: { select: { name: true } },
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deal.findMany({
      where: scopedWonWhere,
      select: { ownerId: true, valueCents: true, closedAt: true },
    }),
    prisma.salesTarget.findMany({
      where: {
        workspaceId,
        userId: { not: null },
        startDate: { lte: target.endDate },
        endDate: { gte: target.startDate },
      },
      orderBy: { createdAt: "desc" },
      select: { userId: true, targetCents: true },
    }),
  ])

  const actualByOwner = new Map<string, number>()
  for (const deal of deals) {
    if (!deal.ownerId) continue
    actualByOwner.set(deal.ownerId, (actualByOwner.get(deal.ownerId) ?? 0) + deal.valueCents)
  }
  const targetActualCents = Array.from(actualByOwner.values()).reduce((sum, value) => sum + value, 0)
  const shareDenominatorCents = targetActualCents > 0 ? targetActualCents : periodWonValueCents

  const userTargetById = new Map<string, number>()
  for (const userTarget of userTargets) {
    if (userTarget.userId && !userTargetById.has(userTarget.userId)) {
      userTargetById.set(userTarget.userId, userTarget.targetCents)
    }
  }

  const fallbackTargetCents = Math.round(target.targetCents / Math.max(members.length, 1))
  const performers = members
    .map((member) => {
      const memberTargetCents = userTargetById.get(member.userId) ?? fallbackTargetCents
      const memberActualCents = actualByOwner.get(member.userId) ?? 0

      return {
        userId: member.userId,
        name: member.user.name || member.user.email,
        roleLabel: member.customRole?.name || (member.role === "admin" ? "Admin" : "Xodim"),
        actualCents: memberActualCents,
        targetCents: memberTargetCents,
        fulfillment: memberTargetCents > 0 ? (memberActualCents / memberTargetCents) * 100 : 0,
        sharePercent: shareDenominatorCents > 0 ? (memberActualCents / shareDenominatorCents) * 100 : 0,
      }
    })
    .sort((a, b) => b.actualCents - a.actualCents)

  return {
    targetCents: target.targetCents,
    actualCents: targetActualCents,
    fulfillment: target.targetCents > 0 ? (targetActualCents / target.targetCents) * 100 : 0,
    period: target.period,
    chartData: buildTargetChartData(target, deals),
    performers,
  }
}

function buildTargetChartData(
  target: { targetCents: number; startDate: Date; endDate: Date },
  deals: { valueCents: number; closedAt: Date | null }[]
) {
  const sortedDeals = deals
    .filter((deal): deal is { valueCents: number; closedAt: Date } => deal.closedAt instanceof Date)
    .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())
  const pointCount = 6
  const startTime = target.startDate.getTime()
  const duration = Math.max(1, target.endDate.getTime() - startTime)
  let dealIndex = 0
  let runningActualCents = 0

  return Array.from({ length: pointCount }, (_, index) => {
    const ratio = index / (pointCount - 1)
    const pointTime = startTime + duration * ratio
    while (dealIndex < sortedDeals.length && sortedDeals[dealIndex].closedAt.getTime() <= pointTime) {
      runningActualCents += sortedDeals[dealIndex].valueCents
      dealIndex += 1
    }

    return {
      date: new Date(pointTime).toISOString(),
      actual: Math.round(runningActualCents / 100),
      target: Math.round((target.targetCents * ratio) / 100),
    }
  })
}
