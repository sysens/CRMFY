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
    filters.userId
  )

  const membershipWhere: Prisma.WorkspaceMemberWhereInput = { workspaceId: filters.workspaceId }
  if (filters.branchIdFilter) membershipWhere.branchId = filters.branchIdFilter

  const managersWithDeals = await prisma.user.findMany({
    where: { memberships: { some: membershipWhere } },
    select: {
      id: true,
      name: true,
      ownedDeals: {
        where: { ...baseWhere, ...createdAtFilter, status: "open" },
        select: { valueCents: true },
      },
    },
  })

  return managersWithDeals
    .map((m) => ({
      id: m.id,
      name: m.name || "Unknown",
      dealCount: m.ownedDeals.length,
      totalValueCents: m.ownedDeals.reduce((sum, d) => sum + d.valueCents, 0),
    }))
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
    filters.userId
  )

  const leadSources = await prisma.leadSource.findMany({
    where: { workspaceId: filters.workspaceId },
    include: {
      deals: {
        where: { ...baseWhere, ...createdAtFilter, status: "open" },
        select: { valueCents: true },
      },
    },
  })

  return leadSources
    .map((s) => ({
      id: s.id,
      name: s.name,
      dealCount: s.deals.length,
      totalValueCents: s.deals.reduce((sum, d) => sum + d.valueCents, 0),
    }))
    .sort((a, b) => b.totalValueCents - a.totalValueCents)
}
