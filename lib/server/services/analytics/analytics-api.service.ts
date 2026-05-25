import { Prisma } from "@prisma/client"

import { orgStructureService } from "@/lib/server/services/org-structure"
import * as repository from "./analytics.repository"

const WEEKDAY_INDEX_BY_NAME: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
}

const DIRECT_SOURCE_KEY = "direct"
const DIRECT_SOURCE_LABEL = "To'g'ridan-to'g'ri"

type RoiProvider =
  | "telegram"
  | "whatsapp"
  | "instagram"
  | "facebook"
  | "tiktok"
  | "httpsms"
  | "amocrm"
  | "sleekflow"
  | "email"
  | "webhook"
  | "sip"
  | "utel"

interface SourceMeta {
  id: string
  name: string
  slug: string
}

interface SourceResolution {
  key: string
  label: string
}

interface RoiAggregateRow {
  source: string
  revenue: number
  spend: number
  profit: number
  roi: number
  dealCount: number
}

interface LeadSourceAggregateRow {
  source: string
  leadCount: number
  dealCount: number
  percentage: number
}

interface MarketingSpendGroupRow {
  utmSource: string | null
  _sum: {
    amountCents: number | null
  }
}

interface LeadLikeRecord {
  leadSourceId: string | null
  utmSource: string | null
  contactLeadSourceId: string | null
  provider: RoiProvider | null
}

const PROVIDER_LABELS: Record<RoiProvider, string> = {
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  httpsms: "SMS",
  amocrm: "AmoCRM",
  sleekflow: "SleekFlow",
  email: "Email",
  webhook: "Webhook",
  sip: "SIP telefoniya",
  utel: "Utel",
}

function createTimeZoneFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  })
}

function extractHeatmapBucket(createdAt: Date, formatter: Intl.DateTimeFormat): { day: number; hour: number } {
  const parts = formatter.formatToParts(createdAt)
  const weekdayPart = parts.find((part) => part.type === "weekday")?.value ?? "Mon"
  const hourPart = parts.find((part) => part.type === "hour")?.value ?? "00"

  return {
    day: WEEKDAY_INDEX_BY_NAME[weekdayPart] ?? 0,
    hour: Number.parseInt(hourPart, 10) || 0,
  }
}

function getPeriodDate(period: string): Date {
  const days = Number.parseInt(period, 10) || 30
  return new Date(Date.now() - days * 86_400_000)
}

function getDateFilter(period: "7d" | "30d" | "90d" | "365d" | "all") {
  if (period === "all") {
    return {}
  }

  const days = Number.parseInt(period, 10)
  return {
    createdAt: {
      gte: new Date(Date.now() - days * 86_400_000),
    },
  }
}

function normalizeSourceValue(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase()
}

async function resolveAnalyticsOrgUnitId(input: {
  workspaceId: string
  orgUnitId?: string
  departmentId?: string
}): Promise<string | undefined> {
  if (input.orgUnitId) {
    return input.orgUnitId
  }

  if (!input.departmentId) {
    return undefined
  }

  const resolvedOrgUnitId = await orgStructureService.resolveMembershipOrgUnitId(
    input.workspaceId,
    null,
    input.departmentId
  )

  return resolvedOrgUnitId ?? undefined
}

async function resolveScopedOrgUnitIds(input: {
  workspaceId: string
  orgUnitId?: string
}): Promise<string[] | undefined> {
  if (!input.orgUnitId) {
    return undefined
  }

  const scopedOrgUnitIds = await orgStructureService.listScopedOrgUnitIds(
    input.workspaceId,
    input.orgUnitId
  )

  return scopedOrgUnitIds.length > 0 ? scopedOrgUnitIds : [input.orgUnitId]
}

function resolveWithUtmOnly(
  utmSource: string | null,
  sourceBySlug: Map<string, SourceMeta>,
  sourceByName: Map<string, SourceMeta>
): SourceResolution {
  const normalized = normalizeSourceValue(utmSource)
  if (!normalized) {
    return { key: DIRECT_SOURCE_KEY, label: DIRECT_SOURCE_LABEL }
  }

  const matched = sourceBySlug.get(normalized) || sourceByName.get(normalized)
  if (matched) {
    return { key: matched.slug, label: matched.name }
  }

  return { key: `utm:${normalized}`, label: utmSource?.trim() || DIRECT_SOURCE_LABEL }
}

function resolveSource(
  payload: LeadLikeRecord,
  sourceById: Map<string, SourceMeta>,
  sourceBySlug: Map<string, SourceMeta>,
  sourceByName: Map<string, SourceMeta>
): SourceResolution {
  const lookupById = (sourceId: string | null): SourceResolution | null => {
    if (!sourceId) {
      return null
    }

    const matched = sourceById.get(sourceId)
    if (!matched) {
      return null
    }

    return { key: matched.slug, label: matched.name }
  }

  const fromLead = lookupById(payload.leadSourceId)
  if (fromLead) {
    return fromLead
  }

  const fromContact = lookupById(payload.contactLeadSourceId)
  if (fromContact) {
    return fromContact
  }

  const normalizedUtm = normalizeSourceValue(payload.utmSource)
  if (normalizedUtm) {
    const matchedUtm = sourceBySlug.get(normalizedUtm) || sourceByName.get(normalizedUtm)
    if (matchedUtm) {
      return { key: matchedUtm.slug, label: matchedUtm.name }
    }

    return {
      key: `utm:${normalizedUtm}`,
      label: payload.utmSource?.trim() || DIRECT_SOURCE_LABEL,
    }
  }

  if (payload.provider) {
    const normalizedProvider = normalizeSourceValue(payload.provider)
    const mapped = sourceBySlug.get(normalizedProvider) || sourceByName.get(normalizedProvider)
    if (mapped) {
      return { key: mapped.slug, label: mapped.name }
    }

    return {
      key: `provider:${normalizedProvider}`,
      label: PROVIDER_LABELS[payload.provider] ?? payload.provider,
    }
  }

  return { key: DIRECT_SOURCE_KEY, label: DIRECT_SOURCE_LABEL }
}

export class AnalyticsApiService {
  async getActivityHeatmap(input: {
    workspaceId: string
    canViewAllDeals: boolean
    userId: string
    timeZone: string
  }) {
    const formatter = createTimeZoneFormatter(input.timeZone)
    const rangeStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

    const messages = await repository.findHeatmapMessages({
      workspaceId: input.workspaceId,
      canViewAllDeals: input.canViewAllDeals,
      userId: input.userId,
      rangeStart,
    })

    const timelineEvents = input.canViewAllDeals
      ? await repository.findHeatmapTimelineEvents(input.workspaceId, rangeStart)
      : []

    const activities = [...messages, ...timelineEvents]
    const heatmap: Record<string, number> = {}

    for (const activity of activities) {
      const bucket = extractHeatmapBucket(new Date(activity.createdAt), formatter)
      const key = `${bucket.day}-${bucket.hour}`
      heatmap[key] = (heatmap[key] || 0) + 1
    }

    const formattedData: Array<{ day: number; hour: number; count: number }> = []
    for (let day = 0; day < 7; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        formattedData.push({
          day,
          hour,
          count: heatmap[`${day}-${hour}`] || 0,
        })
      }
    }

    return formattedData
  }

  async getCallAnalytics(input: {
    workspaceId: string
    from?: string
    to?: string
    userId?: string
    orgUnitId?: string
    departmentId?: string
    includeLegacyUnscoped?: boolean
  }) {
    const resolvedOrgUnitId = await resolveAnalyticsOrgUnitId(input)
    const scopedOrgUnitIds = await resolveScopedOrgUnitIds({
      workspaceId: input.workspaceId,
      orgUnitId: resolvedOrgUnitId,
    })

    const conversationWhere = repository.buildConversationWhere(
      input.workspaceId,
      input.userId,
      {
        orgUnitIds: scopedOrgUnitIds,
        departmentId: input.departmentId,
        includeLegacyUnscoped: input.includeLegacyUnscoped,
      }
    )

    const baseWhere: Prisma.MessageWhereInput = {
      workspaceId: input.workspaceId,
      callType: { not: null },
      ...repository.buildMessageDateWhere(input.from, input.to),
      conversation: conversationWhere,
    }

    const summary = await repository.getCallMetrics(baseWhere)

    const conversations = await repository.findAssignedConversationUsers(conversationWhere)

    const employees = await Promise.all(
      conversations
        .filter(
          (conversation): conversation is typeof conversation & { assignedUserId: string } =>
            Boolean(conversation.assignedUserId)
        )
        .map(async (conversation) => {
          const metrics = await repository.getCallMetrics({
            workspaceId: input.workspaceId,
            callType: { not: null },
            ...repository.buildMessageDateWhere(input.from, input.to),
            conversation: repository.buildConversationWhere(
              input.workspaceId,
              conversation.assignedUserId,
              {
                orgUnitIds: scopedOrgUnitIds,
                departmentId: input.departmentId,
                includeLegacyUnscoped: input.includeLegacyUnscoped,
              }
            ),
          })

          return {
            userId: conversation.assignedUserId,
            userName:
              conversation.assignedUser?.name ||
              conversation.assignedUser?.email ||
              "Noma'lum",
            ...metrics,
          }
        })
    )

    return {
      summary,
      employees: employees.sort((left, right) => right.total - left.total),
    }
  }

  async getFunnelAnalytics(input: {
    workspaceId: string
    pipelineId?: string
    period: "7d" | "30d" | "90d" | "365d" | "all"
    orgUnitId?: string
    departmentId?: string
    includeLegacyUnscoped?: boolean
    canViewAllDeals: boolean
    userId: string
  }) {
    const resolvedOrgUnitId = await resolveAnalyticsOrgUnitId(input)
    const scopedOrgUnitIds = await resolveScopedOrgUnitIds({
      workspaceId: input.workspaceId,
      orgUnitId: resolvedOrgUnitId,
    })
    const ownerFilter = input.canViewAllDeals ? {} : { ownerId: input.userId }
    const pipelines = await repository.findFunnelPipelinesWithStages({
      workspaceId: input.workspaceId,
      pipelineId: input.pipelineId,
      orgUnitIds: scopedOrgUnitIds,
      departmentId: input.departmentId,
      includeLegacyUnscoped: input.includeLegacyUnscoped,
    })

    const targetPipeline = input.pipelineId
      ? pipelines.find((pipeline) => pipeline.id === input.pipelineId) ?? null
      : pipelines[0] ?? null

    if (!targetPipeline) {
      return {
        funnel: [],
        pipeline: null,
        pipelines: [],
        totalDeals: 0,
      }
    }

    const stageCounts = await Promise.all(
      targetPipeline.stages.map(async (stage) => {
        const where = {
          workspaceId: input.workspaceId,
          stageId: stage.id,
          deletedAt: null,
          ...ownerFilter,
          ...getDateFilter(input.period),
        }

        const [total, won, lost, totals] = await Promise.all([
          repository.countDealsByStage(where),
          repository.countDealsByStage({ ...where, status: "won" }),
          repository.countDealsByStage({ ...where, status: "lost" }),
          repository.aggregateDealValue(where),
        ])

        return {
          stageId: stage.id,
          stageName: stage.name,
          color: stage.color || "#6366f1",
          count: total,
          won,
          lost,
          active: total - won - lost,
          valueCents: totals._sum.valueCents ?? 0,
        }
      })
    )

    const totalDeals = stageCounts.reduce((sum, item) => sum + item.count, 0)

    return {
      funnel: stageCounts.map((stage) => ({
        ...stage,
        percentage: totalDeals > 0 ? Math.round((stage.count / totalDeals) * 10_000) / 100 : 0,
        value: stage.valueCents / 100,
      })),
      pipeline: { id: targetPipeline.id, name: targetPipeline.name },
      pipelines: pipelines.map((pipeline) => ({ id: pipeline.id, name: pipeline.name })),
      totalDeals,
    }
  }

  async getSalesOverview(input: {
    workspaceId: string
    period: "7d" | "30d" | "90d" | "365d"
    canViewAllDeals: boolean
    userId: string
  }) {
    const periodStart = getPeriodDate(input.period)
    const ownerFilter = input.canViewAllDeals ? {} : { ownerId: input.userId }

    const wonDeals = await repository.findWonDealsOverview(input.workspaceId, periodStart, ownerFilter)

    const prevStart = new Date(periodStart.getTime() - (Date.now() - periodStart.getTime()))
    const prevWon = await repository.aggregatePreviousWonDeals(input.workspaceId, prevStart, periodStart, ownerFilter)

    const totalRevenue = wonDeals.reduce((sum, deal) => sum + (deal.valueCents || 0), 0) / 100
    const prevRevenue = (prevWon._sum.valueCents || 0) / 100
    const revenueGrowth = prevRevenue > 0 ? ((totalRevenue - prevRevenue) / prevRevenue) * 100 : 0
    const avgDealValue = wonDeals.length > 0 ? totalRevenue / wonDeals.length : 0

    const leaderboardMap = new Map<string, { name: string; revenue: number; deals: number }>()
    for (const deal of wonDeals) {
      if (!deal.ownerId) {
        continue
      }

      const existing =
        leaderboardMap.get(deal.ownerId) ??
        {
          name: deal.owner?.name || deal.owner?.email || "?",
          revenue: 0,
          deals: 0,
        }

      existing.revenue += (deal.valueCents || 0) / 100
      existing.deals += 1
      leaderboardMap.set(deal.ownerId, existing)
    }

    const leaderboard = [...leaderboardMap.entries()]
      .map(([userId, data]) => ({ userId, ...data }))
      .sort((left, right) => right.revenue - left.revenue)
      .slice(0, 10)

    const pipelineBreakdownMap = new Map<string, { name: string; revenue: number; deals: number }>()
    for (const deal of wonDeals) {
      if (!deal.pipeline) {
        continue
      }

      const existing =
        pipelineBreakdownMap.get(deal.pipeline.id) ??
        {
          name: deal.pipeline.name,
          revenue: 0,
          deals: 0,
        }

      existing.revenue += (deal.valueCents || 0) / 100
      existing.deals += 1
      pipelineBreakdownMap.set(deal.pipeline.id, existing)
    }

    const [activeDeals, newLeads] = await Promise.all([
      repository.countOpenDeals(input.workspaceId, ownerFilter),
      repository.countNewLeads(input.workspaceId, periodStart),
    ])

    const conversionRate = newLeads > 0 ? (wonDeals.length / newLeads) * 100 : 0

    return {
      summary: {
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        revenueGrowth: Math.round(revenueGrowth * 10) / 10,
        dealCount: wonDeals.length,
        avgDealValue: Math.round(avgDealValue),
        activeDeals,
        newLeads,
        conversionRate: Math.round(conversionRate * 10) / 10,
      },
      leaderboard,
      pipelineBreakdown: [...pipelineBreakdownMap.values()].sort((left, right) => right.revenue - left.revenue),
      period: input.period,
    }
  }

  async getSalesVelocityBoard(input: {
    workspaceId: string
    canViewAllDeals: boolean
    userId: string
  }) {
    const ownerScope = input.canViewAllDeals ? undefined : input.userId
    const [wonDeals, openDeals, stages] = await Promise.all([
      repository.findVelocityWonDeals(input.workspaceId, ownerScope),
      repository.findVelocityOpenDeals(input.workspaceId, ownerScope),
      repository.findVelocityStages(input.workspaceId),
    ])

    let totalDays = 0
    let closedCount = 0
    for (const deal of wonDeals) {
      if (!deal.closedAt) {
        continue
      }
      const diffDays = (deal.closedAt.getTime() - deal.createdAt.getTime()) / (1000 * 60 * 60 * 24)
      totalDays += diffDays
      closedCount += 1
    }
    const averageVelocityDays = closedCount > 0 ? totalDays / closedCount : 0

    const stageVelocity: Record<string, { totalDays: number; count: number; deals: Array<{ id: string; title: string; daysInStage: number }> }> = {}

    for (const deal of openDeals) {
      const diffDays = (Date.now() - deal.stageChangedAt.getTime()) / (1000 * 60 * 60 * 24)
      const current = stageVelocity[deal.stageId] ?? { totalDays: 0, count: 0, deals: [] }
      current.totalDays += diffDays
      current.count += 1
      current.deals.push({
        id: deal.id,
        title: deal.title || `Bitim ${deal.id.slice(0, 8)}`,
        daysInStage: Math.round(diffDays * 10) / 10,
      })
      stageVelocity[deal.stageId] = current
    }

    const stageStats = stages.map((stage) => {
      const velocity = stageVelocity[stage.id]
      const avgDays = velocity && velocity.count > 0 ? velocity.totalDays / velocity.count : 0
      const deals = velocity
        ? [...velocity.deals].sort((left, right) => right.daysInStage - left.daysInStage).slice(0, 8)
        : []

      return {
        stageId: stage.id,
        stageName: stage.name,
        avgDaysInStage: avgDays,
        dealCount: velocity?.count ?? 0,
        deals,
      }
    })

    return {
      averageVelocityDays,
      stageStats,
    }
  }

  async getRoiDashboard(input: {
    workspaceId: string
    canViewAllDeals: boolean
    canViewAllLeads: boolean
    userId: string
  }) {
    const ownerDealScope = input.canViewAllDeals ? undefined : input.userId
    const ownerLeadScope = input.canViewAllLeads ? undefined : input.userId

    const [leadSources, wonDeals, spendGroups, leads] = await Promise.all([
      repository.findLeadSources(input.workspaceId),
      repository.findWonDealsWithAttribution(input.workspaceId, ownerDealScope),
      repository.groupMarketingSpendByUtmSource(input.workspaceId),
      repository.findLeadsWithAttribution(input.workspaceId, ownerLeadScope),
    ])

    const sourceById = new Map<string, SourceMeta>()
    const sourceBySlug = new Map<string, SourceMeta>()
    const sourceByName = new Map<string, SourceMeta>()

    for (const source of leadSources) {
      sourceById.set(source.id, source)
      sourceBySlug.set(normalizeSourceValue(source.slug), source)
      sourceByName.set(normalizeSourceValue(source.name), source)
    }

    const roiMap = new Map<string, RoiAggregateRow>()
    const visibleSourceKeys = new Set<string>()

    const ensureRoiRow = (key: string, label: string): RoiAggregateRow => {
      const existing = roiMap.get(key)
      if (existing) {
        return existing
      }

      const row: RoiAggregateRow = {
        source: label,
        revenue: 0,
        spend: 0,
        profit: 0,
        roi: 0,
        dealCount: 0,
      }
      roiMap.set(key, row)
      return row
    }

    for (const deal of wonDeals) {
      const resolved = resolveSource(
        {
          leadSourceId: deal.leadSourceId,
          utmSource: deal.utmSource,
          contactLeadSourceId: deal.contact?.leadSourceId ?? null,
          provider: deal.contact?.identities[0]?.provider ?? null,
        },
        sourceById,
        sourceBySlug,
        sourceByName
      )

      const aggregate = ensureRoiRow(resolved.key, resolved.label)
      visibleSourceKeys.add(resolved.key)
      aggregate.revenue += (deal.valueCents || 0) / 100
      aggregate.dealCount += 1
    }

    for (const row of spendGroups as MarketingSpendGroupRow[]) {
      const resolved = resolveWithUtmOnly(row.utmSource, sourceBySlug, sourceByName)
      if (!input.canViewAllDeals && !visibleSourceKeys.has(resolved.key)) {
        continue
      }

      const aggregate = ensureRoiRow(resolved.key, resolved.label)
      aggregate.spend += (row._sum.amountCents || 0) / 100
    }

    const roiData = Array.from(roiMap.values())
      .map((row) => {
        const profit = row.revenue - row.spend
        const roi = row.spend > 0 ? (profit / row.spend) * 100 : 0
        return {
          ...row,
          profit: Math.round(profit * 100) / 100,
          roi: Math.round(roi * 100) / 100,
          revenue: Math.round(row.revenue * 100) / 100,
          spend: Math.round(row.spend * 100) / 100,
        }
      })
      .sort((left, right) => right.revenue - left.revenue)

    const leadMap = new Map<string, { source: string; leadCount: number; dealCount: number }>()
    const ensureLeadRow = (key: string, label: string) => {
      const existing = leadMap.get(key)
      if (existing) {
        return existing
      }

      const row = { source: label, leadCount: 0, dealCount: 0 }
      leadMap.set(key, row)
      return row
    }

    for (const lead of leads) {
      const resolved = resolveSource(
        {
          leadSourceId: lead.leadSourceId,
          utmSource: lead.utmSource,
          contactLeadSourceId: lead.contact?.leadSourceId ?? null,
          provider: lead.contact?.identities[0]?.provider ?? null,
        },
        sourceById,
        sourceBySlug,
        sourceByName
      )
      const aggregate = ensureLeadRow(resolved.key, resolved.label)
      aggregate.leadCount += 1
    }

    for (const deal of wonDeals) {
      const resolved = resolveSource(
        {
          leadSourceId: deal.leadSourceId,
          utmSource: deal.utmSource,
          contactLeadSourceId: deal.contact?.leadSourceId ?? null,
          provider: deal.contact?.identities[0]?.provider ?? null,
        },
        sourceById,
        sourceBySlug,
        sourceByName
      )
      const aggregate = ensureLeadRow(resolved.key, resolved.label)
      aggregate.dealCount += 1
    }

    const totalLeadCount = Array.from(leadMap.values()).reduce((sum, row) => sum + row.leadCount, 0)
    const totalDealCount = Array.from(leadMap.values()).reduce((sum, row) => sum + row.dealCount, 0)
    const denominator = totalLeadCount > 0 ? totalLeadCount : totalDealCount

    const leadSourceData: LeadSourceAggregateRow[] = Array.from(leadMap.values())
      .map((row) => {
        const baseValue = totalLeadCount > 0 ? row.leadCount : row.dealCount
        const percentage = denominator > 0 ? (baseValue / denominator) * 100 : 0

        return {
          source: row.source,
          leadCount: row.leadCount,
          dealCount: row.dealCount,
          percentage: Math.round(percentage * 100) / 100,
        }
      })
      .sort((left, right) => {
        const leftValue = totalLeadCount > 0 ? left.leadCount : left.dealCount
        const rightValue = totalLeadCount > 0 ? right.leadCount : right.dealCount
        return rightValue - leftValue
      })

    const totalRevenue = roiData.reduce((sum, row) => sum + row.revenue, 0)
    const totalSpend = roiData.reduce((sum, row) => sum + row.spend, 0)
    const totalProfit = totalRevenue - totalSpend
    const roas = totalSpend > 0 ? totalRevenue / totalSpend : 0
    const overallRoi = totalSpend > 0 ? (totalProfit / totalSpend) * 100 : 0
    const newCustomers = wonDeals.length
    const cac = newCustomers > 0 ? totalSpend / newCustomers : 0
    const avgDealValue = newCustomers > 0 ? totalRevenue / newCustomers : 0
    const ltv = avgDealValue

    return {
      roiData,
      leadSourceData,
      leadSourceMode: totalLeadCount > 0 ? "lead" : "deal",
      metrics: {
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        totalSpend: Math.round(totalSpend * 100) / 100,
        totalProfit: Math.round(totalProfit * 100) / 100,
        overallRoi: Math.round(overallRoi * 100) / 100,
        roas: Math.round(roas * 100) / 100,
        cac: Math.round(cac * 100) / 100,
        ltv: Math.round(ltv * 100) / 100,
        newCustomers,
        totalLeads: totalLeadCount,
        conversionRate: totalLeadCount > 0 ? Math.round((totalDealCount / totalLeadCount) * 10_000) / 100 : 0,
      },
    }
  }
}

export const analyticsApiService = new AnalyticsApiService()
