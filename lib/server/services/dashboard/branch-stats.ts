import { prisma } from "@/lib/server/db"
import { BranchStats, DashboardFilters, getPeriodBoundaries, buildBaseWhere } from "./types"

interface BranchListRow {
  id: string
  name: string
}

interface OpenBranchStatsRow {
  branchId: string | null
  _count: {
    id: number
  }
  _sum: {
    valueCents: number | null
  }
}

interface WonBranchStatsRow {
  branchId: string | null
  _sum: {
    valueCents: number | null
  }
}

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

  const openByBranch = new Map(
    (openStats as OpenBranchStatsRow[]).map((stat: OpenBranchStatsRow) => [stat.branchId, stat] as const)
  )
  const wonByBranch = new Map(
    (wonStats as WonBranchStatsRow[]).map((stat: WonBranchStatsRow) => [stat.branchId, stat._sum.valueCents || 0] as const)
  )

  const branches: BranchStats[] = (allBranches as BranchListRow[]).map((branch: BranchListRow) => {
    const open = openByBranch.get(branch.id)
    return {
      id: branch.id,
      name: branch.name,
      dealCount: open?._count.id || 0,
      totalValueCents: open?._sum.valueCents || 0,
      wonValueCents: wonByBranch.get(branch.id) || 0,
    }
  })

  return { branches, allBranches }
}
