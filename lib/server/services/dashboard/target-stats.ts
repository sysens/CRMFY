import { prisma } from "@/lib/server/db"
import { buildCurrencyWhere, buildWonDealWhere } from "@/lib/server/services/analytics/deal-outcome"
import { type DealWhereClause, type TargetStats } from "./types"

export interface TargetStatsInput {
  workspaceId: string
  period: string
  start: Date
  end: Date
  now: Date
  periodWonValueCents: number
  /** Dashboard bitim filtri (cheklangan foydalanuvchi uchun ownerId = o'zi) */
  baseWhere: DealWhereClause
  /** Maqsadlar workspace asosiy valyutasida — haqiqiy summa ham shu valyutada hisoblanadi */
  currency: string
  userId: string
  /** deals:view_all — kompaniya maqsadi va barcha xodimlar natijalari */
  canViewAllDeals: boolean
}

function buildTargetWindowWhere(period: string, start: Date, end: Date, now: Date) {
  return period !== "all"
    ? {
        OR: [
          { startDate: { lte: end }, endDate: { gte: start } },
          { startDate: { lte: now }, endDate: { gte: now } },
        ],
      }
    : {
        startDate: { lte: now },
        endDate: { gte: now },
      }
}

export async function fetchTargetStats(input: TargetStatsInput): Promise<TargetStats | null> {
  const { workspaceId, period, start, end, now, periodWonValueCents, baseWhere, currency, userId, canViewAllDeals } = input
  const windowWhere = buildTargetWindowWhere(period, start, end, now)

  // Kompaniya maqsadi — userId bo'lmagan yozuv (shaxsiy maqsadlar bilan aralashmasligi kerak)
  const companyTarget = await prisma.salesTarget.findFirst({
    where: { workspaceId, userId: null, ...windowWhere },
    orderBy: { createdAt: "desc" },
  })

  // Cheklangan foydalanuvchi: o'z maqsadi va o'z natijasi
  const personalTarget = canViewAllDeals
    ? null
    : await prisma.salesTarget.findFirst({
        where: { workspaceId, userId, ...windowWhere },
        orderBy: { createdAt: "desc" },
      })

  const target = personalTarget ?? companyTarget
  if (!target) return null

  const closedAtWindow = { closedAt: { gte: target.startDate, lte: target.endDate } }
  const scopedWonWhere: DealWhereClause = {
    ...baseWhere,
    ...closedAtWindow,
    AND: [buildWonDealWhere(), buildCurrencyWhere(currency)],
  }
  const memberWhere: { workspaceId: string; userId?: string; branchId?: string } = { workspaceId }
  if (!canViewAllDeals) memberWhere.userId = userId
  if (typeof baseWhere.branchId === "string") memberWhere.branchId = baseWhere.branchId

  const [members, deals, userTargets, workspaceMemberCount] = await Promise.all([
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
        userId: canViewAllDeals ? { not: null } : userId,
        startDate: { lte: target.endDate },
        endDate: { gte: target.startDate },
      },
      orderBy: { createdAt: "desc" },
      select: { userId: true, targetCents: true },
    }),
    // Kompaniya maqsadini xodimlarga teng taqsimlash uchun umumiy xodimlar soni
    canViewAllDeals
      ? Promise.resolve<number | null>(null)
      : prisma.workspaceMember.count({
          where: {
            workspaceId,
            ...(typeof baseWhere.branchId === "string" ? { branchId: baseWhere.branchId } : {}),
          },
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

  const memberCountForSplit = workspaceMemberCount ?? members.length
  const fallbackTargetCents = companyTarget
    ? Math.round(companyTarget.targetCents / Math.max(memberCountForSplit, 1))
    : 0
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

  // Cheklangan foydalanuvchi uchun maqsad: shaxsiy maqsad yoki kompaniya maqsadining ulushi
  const effectiveTargetCents = canViewAllDeals
    ? target.targetCents
    : personalTarget?.targetCents ?? fallbackTargetCents

  if (effectiveTargetCents <= 0 && !canViewAllDeals) return null

  return {
    targetCents: effectiveTargetCents,
    actualCents: targetActualCents,
    fulfillment: effectiveTargetCents > 0 ? (targetActualCents / effectiveTargetCents) * 100 : 0,
    period: target.period,
    chartData: buildTargetChartData(
      { targetCents: effectiveTargetCents, startDate: target.startDate, endDate: target.endDate },
      deals
    ),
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
