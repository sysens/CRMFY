/**
 * Analytics Service
 *
 * Bu service barcha analytics logikasini o'z ichiga oladi:
 * - Funnel analytics (pipeline stages va conversion)
 * - Manager efficiency (deals, win rate, revenue)
 * - Sales forecasting (weighted revenue prediction)
 * - Sales velocity metrics
 * - ROI calculations
 *
 * Yutilgan/ochiq bitim ta'rifi `deal-outcome` dagi yagona qoidadan olinadi.
 * Pul summalari faqat workspace asosiy valyutasidagi bitimlardan jamlanadi.
 */
import type { Prisma } from "@prisma/client"

import { logger } from "@/lib/server/logger"
import { analyticsOwnerScopeKey, withAnalyticsCache } from "./analytics-cache"
import * as repository from "./analytics.repository"
import {
  AnalyticsResult,
  FunnelPipeline,
  ManagerEfficiency,
  SalesForecast,
  SalesVelocityResult,
  ROIMetrics,
  DEFAULT_STAGE_PROBABILITIES,
} from "./analytics.types"
import {
  buildCurrencyWhere,
  buildOpenDealWhere,
  buildWonDealWhere,
  isSameCurrency,
} from "./deal-outcome"
import { getWorkspaceDefaultCurrency } from "./workspace-time-zone"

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

interface WonDealCycleRow {
  id: string
  valueCents: number
  currency: string
  createdAt: Date
  closedAt: Date | null
}

interface SourceWonDealRow {
  valueCents: number
  currency: string
  utmSource: string | null
}

interface LeadSourceWithDealsRow {
  id: string
  name: string
  slug: string
  deals: SourceWonDealRow[]
}

function ownerIdForScope(scope: AnalyticsScope): string | undefined {
  return scope.canViewAllDeals ? undefined : scope.userId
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
    const currency = await getWorkspaceDefaultCurrency(workspaceId)

    return withAnalyticsCache(
      {
        kind: "overview",
        workspaceId,
        scopeKey: analyticsOwnerScopeKey(ownerIdForScope(resolvedScope)),
        params: [currency],
      },
      async () => {
        const [funnel, efficiency, forecast] = await Promise.all([
          this.getFunnelAnalytics(workspaceId, resolvedScope),
          this.getManagerEfficiency(workspaceId, resolvedScope, currency),
          this.getSalesForecast(workspaceId, resolvedScope, currency),
        ])

        logger.debug({
          type: "analytics",
          event: "analytics_fetched",
          workspaceId,
        })

        return { funnel, efficiency, forecast, currency }
      }
    )
  }

  /**
   * Get funnel analytics for all pipelines
   * Calculates stage-by-stage conversion rates
   */
  async getFunnelAnalytics(workspaceId: string, scope: AnalyticsScope): Promise<FunnelPipeline[]> {
    const ownerWhere = scope.canViewAllDeals ? {} : { ownerId: scope.userId }
    const pipelines = (await repository.findFunnelPipelines(workspaceId, ownerWhere)) as FunnelPipelineRow[]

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
   * Includes deals count, win rate, and total revenue per manager.
   * Hisob SQL GROUP BY bilan (har bir menejerning barcha bitimlari yuklanmaydi).
   */
  async getManagerEfficiency(
    workspaceId: string,
    scope: AnalyticsScope,
    currency?: string
  ): Promise<ManagerEfficiency[]> {
    const resolvedCurrency = currency ?? (await getWorkspaceDefaultCurrency(workspaceId))
    const ownerId = ownerIdForScope(scope)
    const users = await repository.findEfficiencyUsers(workspaceId, ownerId)
    if (users.length === 0) return []

    const baseWhere: Prisma.DealWhereInput = {
      workspaceId,
      deletedAt: null,
      ownerId: ownerId ?? { not: null },
    }

    const [totalRows, wonRows, revenueRows] = await Promise.all([
      repository.groupDealCountsByOwner(baseWhere),
      repository.groupDealCountsByOwner({ ...baseWhere, AND: [buildWonDealWhere()] }),
      repository.groupDealValueByOwner({
        ...baseWhere,
        AND: [buildWonDealWhere(), buildCurrencyWhere(resolvedCurrency)],
      }),
    ])

    const totalByOwner = new Map(totalRows.map((row) => [row.ownerId, row._count._all]))
    const wonByOwner = new Map(wonRows.map((row) => [row.ownerId, row._count._all]))
    const revenueByOwner = new Map(revenueRows.map((row) => [row.ownerId, Number(row._sum.valueCents ?? 0)]))

    return users.map((user) => {
      const totalDeals = totalByOwner.get(user.id) ?? 0
      const wonDeals = wonByOwner.get(user.id) ?? 0
      const totalRevenueCents = revenueByOwner.get(user.id) ?? 0

      return {
        id: user.id,
        name: user.name ?? user.email,
        totalDeals,
        wonDeals,
        winRate: totalDeals > 0 ? Math.round((wonDeals / totalDeals) * 100) : 0,
        totalRevenue: totalRevenueCents / 100,
      }
    })
  }

  /**
   * Get sales forecast based on weighted probability
   * Uses stage-based probability to predict revenue
   */
  async getSalesForecast(
    workspaceId: string,
    scope: AnalyticsScope,
    currency?: string
  ): Promise<SalesForecast> {
    const resolvedCurrency = currency ?? (await getWorkspaceDefaultCurrency(workspaceId))
    const ownerId = ownerIdForScope(scope)
    const baseWhere: Prisma.DealWhereInput = {
      workspaceId,
      deletedAt: null,
      ...(ownerId ? { ownerId } : {}),
    }

    const [countRows, valueRows] = await Promise.all([
      repository.groupDealCountsByStage({ ...baseWhere, AND: [buildOpenDealWhere()] }),
      repository.groupDealValueByStage({
        ...baseWhere,
        AND: [buildOpenDealWhere(), buildCurrencyWhere(resolvedCurrency)],
      }),
    ])

    const stageIds = valueRows.map((row) => row.stageId)
    const stages = stageIds.length > 0 ? await repository.findStageNames(workspaceId, stageIds) : []
    const stageNameById = new Map(stages.map((stage) => [stage.id, stage.name]))

    let forecastedRevenue = 0
    let potentialRevenueCents = 0
    for (const row of valueRows) {
      const valueCents = Number(row._sum.valueCents ?? 0)
      const prob = DEFAULT_STAGE_PROBABILITIES[stageNameById.get(row.stageId) ?? ""] ?? 30
      forecastedRevenue += (valueCents * prob) / 100
      potentialRevenueCents += valueCents
    }

    return {
      openDealsCount: countRows.reduce((sum, row) => sum + row._count._all, 0),
      weightedRevenue: Math.round(forecastedRevenue) / 100,
      potentialRevenue: potentialRevenueCents / 100,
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
    const currency = await getWorkspaceDefaultCurrency(workspaceId)
    const ownerWhere = resolvedScope.canViewAllDeals ? {} : { ownerId: resolvedScope.userId }
    const startDate = new Date(Date.now() - days * 86_400_000)

    const wonDeals = (await repository.findWonDealsForVelocity(workspaceId, startDate, ownerWhere)) as WonDealCycleRow[]
    const totalDeals = await repository.countClosedDealsForVelocity(workspaceId, startDate, ownerWhere)

    if (wonDeals.length === 0) {
      return {
        avgDealValue: 0,
        avgSalesCycle: 0,
        winRate: 0,
        velocity: 0,
        trends: [],
        currency,
      }
    }

    const dealsInCurrency = wonDeals.filter((d: WonDealCycleRow) => isSameCurrency(d.currency, currency))
    const totalValue = dealsInCurrency.reduce((sum: number, d: WonDealCycleRow) => sum + d.valueCents, 0)
    const avgDealValue = dealsInCurrency.length > 0 ? totalValue / dealsInCurrency.length / 100 : 0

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
      currency,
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
    const currency = await getWorkspaceDefaultCurrency(workspaceId)
    const ownerWhere = resolvedScope.canViewAllDeals ? {} : { ownerId: resolvedScope.userId }
    const now = new Date()
    const defaultStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const defaultEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)

    const start = periodStart || defaultStart
    const end = periodEnd || defaultEnd

    const [sources, marketingSpends] = await Promise.all([
      repository.findLeadSourcesWithWonDeals(workspaceId, start, end, ownerWhere) as Promise<LeadSourceWithDealsRow[]>,
      resolvedScope.canViewAllDeals
        ? repository.findMarketingSpends(workspaceId, start, end, currency)
        : Promise.resolve([]),
    ])

    const spendBySource = new Map<string, number>()
    for (const spend of marketingSpends) {
      const current = spendBySource.get(spend.utmSource) || 0
      spendBySource.set(spend.utmSource, current + spend.amountCents)
    }

    const bySource = sources.map((s: LeadSourceWithDealsRow) => {
      const revenue = s.deals
        .filter((d: SourceWonDealRow) => isSameCurrency(d.currency, currency))
        .reduce((sum: number, d: SourceWonDealRow) => sum + d.valueCents, 0) / 100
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
      currency,
    }
  }
}

export const analyticsService = new AnalyticsService()
