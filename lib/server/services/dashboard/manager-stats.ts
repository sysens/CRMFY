import { prisma } from "@/lib/server/db"
import { Prisma } from "@prisma/client"
import { ManagerStats, SourceStats, DashboardFilters, getPeriodBoundaries, buildBaseWhere } from "./types"

export async function fetchManagerStats(filters: DashboardFilters): Promise<ManagerStats[]> {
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
    filters.userId,
    filters.pipelineIdFilter
  )

  // Optimized: Use groupBy to avoid N+1 query
  const [dealStats, members] = await Promise.all([
    prisma.deal.groupBy({
      by: ["ownerId"],
      where: { ...baseWhere, ...createdAtFilter, status: "open" },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
    prisma.workspaceMember.findMany({
      where: { 
        workspaceId: filters.workspaceId,
        ...(filters.branchIdFilter ? { branchId: filters.branchIdFilter } : {}),
      },
      select: {
        userId: true,
        user: { select: { id: true, name: true } },
      },
    }),
  ])

  const dealsByOwner = new Map(dealStats.map((d) => [d.ownerId, d]))
  
  return members
    .map((m) => {
      const stats = dealsByOwner.get(m.userId)
      return {
        id: m.user.id,
        name: m.user.name || "Unknown",
        dealCount: stats?._count.id || 0,
        totalValueCents: stats?._sum.valueCents || 0,
      }
    })
    .sort((a, b) => b.totalValueCents - a.totalValueCents)
}

export async function fetchLeadSourceStats(filters: DashboardFilters): Promise<SourceStats[]> {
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
    filters.userId,
    filters.pipelineIdFilter
  )

  // Optimized: Use groupBy to avoid N+1 query
  const [dealStats, leadSources] = await Promise.all([
    prisma.deal.groupBy({
      by: ["leadSourceId"],
      where: { ...baseWhere, ...createdAtFilter, status: "open", leadSourceId: { not: null } },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
    prisma.leadSource.findMany({
      where: { workspaceId: filters.workspaceId },
      select: { id: true, name: true },
    }),
  ])

  const dealsBySource = new Map(dealStats.map((d) => [d.leadSourceId, d]))

  return leadSources
    .map((s) => {
      const stats = dealsBySource.get(s.id)
      return {
        id: s.id,
        name: s.name,
        dealCount: stats?._count.id || 0,
        totalValueCents: stats?._sum.valueCents || 0,
      }
    })
    .sort((a, b) => b.totalValueCents - a.totalValueCents)
}
