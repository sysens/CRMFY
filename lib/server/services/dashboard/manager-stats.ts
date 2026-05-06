import { prisma } from "@/lib/server/db"
import { ManagerStats, SourceStats, DashboardFilters, getPeriodBoundaries, buildBaseWhere } from "./types"

interface OwnerDealStatsRow {
  ownerId: string | null
  _count: {
    id: number
  }
  _sum: {
    valueCents: number | null
  }
}

interface LeadSourceDealStatsRow {
  leadSourceId: string | null
  _count: {
    id: number
  }
  _sum: {
    valueCents: number | null
  }
}

interface WorkspaceMemberRow {
  userId: string
  user: {
    id: string
    name: string | null
  }
}

interface LeadSourceRow {
  id: string
  name: string
}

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

  const dealsByOwner = new Map(
    (dealStats as OwnerDealStatsRow[]).map((stat: OwnerDealStatsRow) => [stat.ownerId, stat] as const)
  )
  
  return (members as WorkspaceMemberRow[])
    .map((member: WorkspaceMemberRow) => {
      const stats = dealsByOwner.get(member.userId)
      return {
        id: member.user.id,
        name: member.user.name || "Noma'lum",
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

  const dealsBySource = new Map(
    (dealStats as LeadSourceDealStatsRow[]).map((stat: LeadSourceDealStatsRow) => [stat.leadSourceId, stat] as const)
  )

  return (leadSources as LeadSourceRow[])
    .map((source: LeadSourceRow) => {
      const stats = dealsBySource.get(source.id)
      return {
        id: source.id,
        name: source.name,
        dealCount: stats?._count.id || 0,
        totalValueCents: stats?._sum.valueCents || 0,
      }
    })
    .sort((a, b) => b.totalValueCents - a.totalValueCents)
}
