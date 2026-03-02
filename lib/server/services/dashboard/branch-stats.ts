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
  const closedAtFilter = filters.period !== "all" ? { closedAt: { gte: start, lte: end } } : {}
  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId,
    filters.pipelineIdFilter
  )

  // Optimized: Use groupBy to avoid N+1 query
  const [allBranches, openStats, wonStats] = await Promise.all([
    prisma.branch.findMany({
      where: { workspaceId: filters.workspaceId },
      select: { id: true, name: true },
    }),
    prisma.deal.groupBy({
      by: ["branchId"],
      where: { ...baseWhere, ...createdAtFilter, status: "open", branchId: { not: null } },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["branchId"],
      where: { ...baseWhere, ...closedAtFilter, status: "won", branchId: { not: null } },
      _sum: { valueCents: true },
    }),
  ])

  const openByBranch = new Map(openStats.map((d) => [d.branchId, d]))
  const wonByBranch = new Map(wonStats.map((d) => [d.branchId, d._sum.valueCents || 0]))

  const branches: BranchStats[] = allBranches.map((b) => {
    const open = openByBranch.get(b.id)
    return {
      id: b.id,
      name: b.name,
      dealCount: open?._count.id || 0,
      totalValueCents: open?._sum.valueCents || 0,
      wonValueCents: wonByBranch.get(b.id) || 0,
    }
  })

  return { branches, allBranches }
}
