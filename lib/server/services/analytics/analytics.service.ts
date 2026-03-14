/**
 * Analytics Service
 * 
 * Bu service barcha analytics logikasini o'z ichiga oladi:
 * - Funnel analytics (pipeline stages va conversion)
 * - Manager efficiency (deals, win rate, revenue)
 * - Sales forecasting (weighted revenue prediction)
 * - Sales velocity metrics
 * - ROI calculations
 */

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  AnalyticsResult,
  FunnelPipeline,
  ManagerEfficiency,
  SalesForecast,
  SalesVelocityResult,
  ROIMetrics,
  DEFAULT_STAGE_PROBABILITIES,
} from "./analytics.types"

interface AnalyticsScope {
  canViewAllDeals: boolean
  userId: string
}

interface PipelineStageCountRow {
  id: string
  name: string
  _count: {
    deals: number
  }
}

interface FunnelPipelineRow {
  id: string
  name: string
  stages: PipelineStageCountRow[]
}

interface OwnedDealValueRow {
  status: string
  valueCents: number
}

interface ManagerWithDealsRow {
  id: string
  name: string | null
  email: string
  ownedDeals: OwnedDealValueRow[]
}

interface WonDealCycleRow {
  id: string
  valueCents: number
  createdAt: Date
  closedAt: Date | null
}

interface ForecastDealRow {
  valueCents: number
  stage: {
    name: string
  }
}

interface SourceWonDealRow {
  valueCents: number
  utmSource: string | null
}

interface LeadSourceWithDealsRow {
  id: string
  name: string
  slug: string
  deals: SourceWonDealRow[]
}

export class AnalyticsService {
  /**
   * Get complete analytics for a workspace
   * Includes funnel, manager efficiency, and sales forecast
   */
  async getAnalytics(workspaceId: string, scope?: AnalyticsScope): Promise<AnalyticsResult> {
    const resolvedScope: AnalyticsScope = scope ?? {
      canViewAllDeals: true,
      userId: "",
    }
    const [funnel, efficiency, forecast] = await Promise.all([
      this.getFunnelAnalytics(workspaceId, resolvedScope),
      this.getManagerEfficiency(workspaceId, resolvedScope),
      this.getSalesForecast(workspaceId, resolvedScope),
    ])

    logger.debug({
      type: "analytics",
      event: "analytics_fetched",
      workspaceId,
    })

    return { funnel, efficiency, forecast }
  }

  /**
   * Get funnel analytics for all pipelines
   * Calculates stage-by-stage conversion rates
   */
  async getFunnelAnalytics(workspaceId: string, scope: AnalyticsScope): Promise<FunnelPipeline[]> {
    const ownerWhere = scope.canViewAllDeals ? {} : { ownerId: scope.userId }
    const pipelines = (await prisma.pipeline.findMany({
      where: { workspaceId, deletedAt: null },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { order: "asc" },
          include: {
            _count: {
              select: { deals: { where: { deletedAt: null, ...ownerWhere } } },
            },
          },
        },
      },
    })) as FunnelPipelineRow[]

    return pipelines.map((p: FunnelPipelineRow) => ({
      id: p.id,
      name: p.name,
      stages: p.stages.map((s: PipelineStageCountRow, index: number) => {
        const count = s._count.deals
        const prevCount = index > 0 ? p.stages[index - 1]._count.deals : count
        const conversion = prevCount > 0 ? (count / prevCount) * 100 : 0
        return {
          id: s.id,
          name: s.name,
          count,
          conversion: Math.round(conversion * 100) / 100,
        }
      }),
    }))
  }

  /**
   * Get manager efficiency metrics
   * Includes deals count, win rate, and total revenue per manager
   */
  async getManagerEfficiency(workspaceId: string, scope: AnalyticsScope): Promise<ManagerEfficiency[]> {
    if (!scope.canViewAllDeals) {
      const user = (await prisma.user.findFirst({
        where: {
          id: scope.userId,
          memberships: { some: { workspaceId } },
        },
        include: {
          ownedDeals: {
            where: { workspaceId, deletedAt: null },
          },
        },
      })) as ManagerWithDealsRow | null
      if (!user) return []

      const totalDeals = user.ownedDeals.length
      const wonDeals = user.ownedDeals.filter((d: OwnedDealValueRow) => d.status === "won").length
      const totalRevenue = user.ownedDeals
        .filter((d: OwnedDealValueRow) => d.status === "won")
        .reduce((sum: number, d: OwnedDealValueRow) => sum + d.valueCents, 0)

      return [
        {
          id: user.id,
          name: user.name ?? user.email,
          totalDeals,
          wonDeals,
          winRate: totalDeals > 0 ? Math.round((wonDeals / totalDeals) * 100) : 0,
          totalRevenue: totalRevenue / 100,
        },
      ]
    }

    const managers = (await prisma.user.findMany({
      where: {
        memberships: { some: { workspaceId } },
      },
      include: {
        ownedDeals: {
          where: { workspaceId, deletedAt: null },
        },
      },
    })) as ManagerWithDealsRow[]

    return managers.map((m: ManagerWithDealsRow) => {
      const totalDeals = m.ownedDeals.length
      const wonDeals = m.ownedDeals.filter((d: OwnedDealValueRow) => d.status === "won").length
      const totalRevenue = m.ownedDeals
        .filter((d: OwnedDealValueRow) => d.status === "won")
        .reduce((sum: number, d: OwnedDealValueRow) => sum + d.valueCents, 0)

      return {
        id: m.id,
        name: m.name ?? m.email,
        totalDeals,
        wonDeals,
        winRate: totalDeals > 0 ? Math.round((wonDeals / totalDeals) * 100) : 0,
        totalRevenue: totalRevenue / 100,
      }
    })
  }

  /**
   * Get sales forecast based on weighted probability
   * Uses stage-based probability to predict revenue
   */
  async getSalesForecast(workspaceId: string, scope: AnalyticsScope): Promise<SalesForecast> {
    const ownerWhere = scope.canViewAllDeals ? {} : { ownerId: scope.userId }
    const deals = (await prisma.deal.findMany({
      where: { workspaceId, deletedAt: null, status: "open", ...ownerWhere },
      include: { stage: true },
    })) as ForecastDealRow[]

    let forecastedRevenue = 0
    deals.forEach((d: ForecastDealRow) => {
      const prob = DEFAULT_STAGE_PROBABILITIES[d.stage.name] ?? 30
      forecastedRevenue += (d.valueCents * prob) / 100
    })

    return {
      openDealsCount: deals.length,
      weightedRevenue: Math.round(forecastedRevenue) / 100,
      potentialRevenue: deals.reduce((sum: number, d: ForecastDealRow) => sum + d.valueCents, 0) / 100,
    }
  }

  /**
   * Get sales velocity metrics
   * Calculates average deal value, cycle time, and velocity
   */
  async getSalesVelocity(
    workspaceId: string,
    days: number = 30,
    scope?: AnalyticsScope
  ): Promise<SalesVelocityResult> {
    const resolvedScope: AnalyticsScope = scope ?? {
      canViewAllDeals: true,
      userId: "",
    }
    const ownerWhere = resolvedScope.canViewAllDeals ? {} : { ownerId: resolvedScope.userId }
    const startDate = new Date()
    startDate.setDate(startDate.getDate() - days)

    const wonDeals = (await prisma.deal.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        status: "won",
        closedAt: { gte: startDate },
        ...ownerWhere,
      },
      select: {
        id: true,
        valueCents: true,
        createdAt: true,
        closedAt: true,
      },
    })) as WonDealCycleRow[]

    const totalDeals = await prisma.deal.count({
      where: {
        workspaceId,
        deletedAt: null,
        closedAt: { gte: startDate },
        ...ownerWhere,
      },
    })

    if (wonDeals.length === 0) {
      return {
        avgDealValue: 0,
        avgSalesCycle: 0,
        winRate: 0,
        velocity: 0,
        trends: [],
      }
    }

    const totalValue = wonDeals.reduce((sum: number, d: WonDealCycleRow) => sum + d.valueCents, 0)
    const avgDealValue = totalValue / wonDeals.length / 100

    const totalCycleDays = wonDeals.reduce((sum: number, d: WonDealCycleRow) => {
      if (!d.closedAt) return sum
      const cycleDays = Math.ceil(
        (d.closedAt.getTime() - d.createdAt.getTime()) / (1000 * 60 * 60 * 24)
      )
      return sum + cycleDays
    }, 0)
    const avgSalesCycle = totalCycleDays / wonDeals.length

    const winRate = totalDeals > 0 ? (wonDeals.length / totalDeals) * 100 : 0
    const velocity = avgSalesCycle > 0 
      ? (wonDeals.length * avgDealValue * (winRate / 100)) / avgSalesCycle 
      : 0

    return {
      avgDealValue,
      avgSalesCycle: Math.round(avgSalesCycle * 10) / 10,
      winRate: Math.round(winRate * 10) / 10,
      velocity: Math.round(velocity * 100) / 100,
      trends: [],
    }
  }

  /**
   * Get ROI metrics by lead source
   * Uses MarketingSpend table for investment tracking
   */
  async getROIMetrics(
    workspaceId: string,
    periodStart?: Date,
    periodEnd?: Date,
    scope?: AnalyticsScope
  ): Promise<ROIMetrics> {
    const resolvedScope: AnalyticsScope = scope ?? {
      canViewAllDeals: true,
      userId: "",
    }
    const ownerWhere = resolvedScope.canViewAllDeals ? {} : { ownerId: resolvedScope.userId }
    const now = new Date()
    const defaultStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const defaultEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    
    const start = periodStart || defaultStart
    const end = periodEnd || defaultEnd

    const [sources, marketingSpends] = await Promise.all([
      prisma.leadSource.findMany({
        where: { workspaceId, deletedAt: null },
        include: {
          deals: {
            where: { 
              deletedAt: null, 
              status: "won",
              closedAt: { gte: start, lte: end },
              ...ownerWhere,
            },
            select: { valueCents: true, utmSource: true },
          },
        },
      }) as Promise<LeadSourceWithDealsRow[]>,
      resolvedScope.canViewAllDeals
        ? prisma.marketingSpend.findMany({
            where: {
              workspaceId,
              periodStart: { gte: start },
              periodEnd: { lte: end },
            },
          })
        : Promise.resolve([]),
    ])

    const spendBySource = new Map<string, number>()
    for (const spend of marketingSpends) {
      const current = spendBySource.get(spend.utmSource) || 0
      spendBySource.set(spend.utmSource, current + spend.amountCents)
    }

    const bySource = sources.map((s: LeadSourceWithDealsRow) => {
      const revenue = s.deals.reduce((sum: number, d: SourceWonDealRow) => sum + d.valueCents, 0) / 100
      const investment = (spendBySource.get(s.slug) || 0) / 100
      const roi = investment > 0 ? ((revenue - investment) / investment) * 100 : 0

      return {
        sourceId: s.id,
        sourceName: s.name,
        investment,
        revenue,
        roi: Math.round(roi * 100) / 100,
        dealCount: s.deals.length,
      }
    })

    const totalRevenue = bySource.reduce((sum, s) => sum + s.revenue, 0)
    const totalInvestment = bySource.reduce((sum, s) => sum + s.investment, 0)
    const roi = totalInvestment > 0 
      ? ((totalRevenue - totalInvestment) / totalInvestment) * 100 
      : 0

    return {
      totalInvestment,
      totalRevenue,
      roi: Math.round(roi * 100) / 100,
      bySource,
    }
  }
}

export const analyticsService = new AnalyticsService()
