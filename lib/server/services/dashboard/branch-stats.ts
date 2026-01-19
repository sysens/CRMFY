import { prisma } from "@/lib/server/db"
import { BranchStats, DashboardFilters, getPeriodBoundaries, buildBaseWhere } from "./types"

export async function fetchBranchStats(filters: DashboardFilters): Promise<{
  branches: BranchStats[]
  allBranches: { id: string; name: string }[]
}> {
  const { start, end } = getPeriodBoundaries(
    filters.period,
    filters.tzOffsetMinutes,
    filters.customStartDate,
    filters.customEndDate
  )
  const createdAtFilter = filters.period !== "all" ? { createdAt: { gte: start, lte: end } } : {}
  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId
  )

  const branchesData = await prisma.branch.findMany({
    where: { workspaceId: filters.workspaceId },
    include: {
      deals: {
        where: { ...baseWhere, ...createdAtFilter },
        select: { status: true, valueCents: true, closedAt: true },
      },
    },
  })

  const allBranches = branchesData.map((b) => ({ id: b.id, name: b.name }))
  const branches: BranchStats[] = branchesData.map((b) => {
    const openDeals = b.deals.filter((d) => d.status === "open")
    const wonDeals = b.deals.filter(
      (d) =>
        d.status === "won" &&
        (filters.period === "all" || (d.closedAt && d.closedAt >= start && d.closedAt <= end))
    )
    return {
      id: b.id,
      name: b.name,
      dealCount: openDeals.length,
      totalValueCents: openDeals.reduce((sum, d) => sum + d.valueCents, 0),
      wonValueCents: wonDeals.reduce((sum, d) => sum + d.valueCents, 0),
    }
  })

  return { branches, allBranches }
}
