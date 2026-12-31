import type { Prisma } from "@prisma/client"

import { logger } from "@/lib/server/logger"
import { StageType } from "@/lib/server/services/deal/deal.enums"
import { getEffectiveStageType } from "@/lib/server/services/deal/stage-status"
import { orgStructureService } from "@/lib/server/services/org-structure"

import { analyticsOwnerScopeKey, withAnalyticsCache } from "./analytics-cache"
import { resolveAnalyticsPeriod } from "./analytics-range"
import * as repository from "./analytics.repository"
import { toCallMetricBucket } from "./call-type"
import {
  buildCurrencyWhere,
  buildLostDealWhere,
  buildWonDealWhere,
  isSameCurrency,
} from "./deal-outcome"
import { FALLBACK_TIME_ZONE, normalizeTimeZone, toZonedWallClock } from "./time-zone"
import { getWorkspaceDefaultCurrency } from "./workspace-time-zone"

const DIRECT_SOURCE_KEY = "direct"
const DIRECT_SOURCE_LABEL = "To'g'ridan-to'g'ri"

const MS_PER_DAY = 86_400_000
const SECONDS_PER_DAY = 86_400
const HEATMAP_RANGE_DAYS = 30
const VELOCITY_DEALS_PER_STAGE = 8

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

interface StageCountRow {
  stageId: string
  _count: { _all: number }
}

interface CallEmployeeAccumulator {
  total: number
  incoming: number
  outgoing: number
  missed: number
  durationSum: number
  durationCount: number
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

function getPeriodDate(period: string, now: number): Date {
  const days = Number.parseInt(period, 10) || 30
  return new Date(now - days * MS_PER_DAY)
}

function getDateFilter(period: "7d" | "30d" | "90d" | "365d" | "all") {
  if (period === "all") {
    return {}
  }

  const days = Number.parseInt(period, 10)
  return {
    createdAt: {
      gte: new Date(Date.now() - days * MS_PER_DAY),
    },
  }
}

function toStageCountMap(rows: StageCountRow[]): Map<string, number> {
  return new Map(rows.map((row) => [row.stageId, row._count._all]))
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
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
  /**
   * So'nggi 30 kunlik faollik xaritasi (hafta kuni × soat).
   * Bucket'lar SQL'da workspace (yoki tasdiqlangan override) timezone'ida
   * guruhlanadi — xabarlar xotiraga yuklanmaydi.
   * Natija: day 0 = Dushanba ... 6 = Yakshanba.
   */
  async getActivityHeatmap(input: {
    workspaceId: string
    canViewAllDeals: boolean
    userId: string
    timeZone: string
  }) {
    const timeZone = normalizeTimeZone(input.timeZone)
    const scopeUserId = input.canViewAllDeals ? undefined : input.userId

    return withAnalyticsCache(
      {
        kind: "heatmap",
        workspaceId: input.workspaceId,
        scopeKey: analyticsOwnerScopeKey(scopeUserId),
        params: [timeZone, HEATMAP_RANGE_DAYS],
      },
      async () => {
        try {
          return await this.computeActivityHeatmap(input.workspaceId, scopeUserId, timeZone)
        } catch (error) {
          if (timeZone === FALLBACK_TIME_ZONE) {
            throw error
          }
          // PostgreSQL ba'zi IANA nomlarini tanimasligi mumkin — UTC bilan qayta urinamiz.
          logger.warn(
            { err: error, workspaceId: input.workspaceId, timeZone },
            "[analytics] heatmap timezone query failed, retrying with UTC"
          )
          return this.computeActivityHeatmap(input.workspaceId, scopeUserId, FALLBACK_TIME_ZONE)
        }
      }
    )
  }

  private async computeActivityHeatmap(
    workspaceId: string,
    scopeUserId: string | undefined,
    timeZone: string
  ): Promise<Array<{ day: number; hour: number; count: number }>> {
    const rangeStart = new Date(Date.now() - HEATMAP_RANGE_DAYS * MS_PER_DAY)

    const [messageBuckets, timelineBuckets] = await Promise.all([
      repository.groupHeatmapMessageBuckets({ workspaceId, rangeStart, timeZone, scopeUserId }),
      scopeUserId
        ? Promise.resolve([] as repository.HeatmapBucketRow[])
        : repository.groupHeatmapTimelineBuckets({ workspaceId, rangeStart, timeZone }),
    ])

    const heatmap = new Map<string, number>()
    for (const bucket of [...messageBuckets, ...timelineBuckets]) {
      // PostgreSQL DOW: 0 = Yakshanba → UI: 0 = Dushanba
      const day = (Number(bucket.dow) + 6) % 7
      const hour = Number(bucket.hour)
      const key = `${day}-${hour}`
      heatmap.set(key, (heatmap.get(key) ?? 0) + Number(bucket.count))
    }

    const formattedData: Array<{ day: number; hour: number; count: number }> = []
    for (let day = 0; day < 7; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        formattedData.push({
          day,
          hour,
          count: heatmap.get(`${day}-${hour}`) ?? 0,
        })
      }
    }

    return formattedData
  }

  async getCallAnalytics(input: {
    workspaceId: string
    from?: Date
    to?: Date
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

    const orgScope: repository.AnalyticsOrgScopeInput = {
      orgUnitIds: scopedOrgUnitIds,
      departmentId: input.departmentId,
      includeLegacyUnscoped: input.includeLegacyUnscoped,
    }

    return withAnalyticsCache(
      {
        kind: "calls",
        workspaceId: input.workspaceId,
        scopeKey: analyticsOwnerScopeKey(input.userId),
        params: [
          input.from?.toISOString(),
          input.to?.toISOString(),
          (scopedOrgUnitIds ?? []).join(","),
          input.departmentId,
          input.includeLegacyUnscoped ? 1 : 0,
        ],
      },
      async () => {
        const conversationWhere = repository.buildConversationWhere(
          input.workspaceId,
          input.userId,
          orgScope
        )

        const baseWhere: Prisma.MessageWhereInput = {
          workspaceId: input.workspaceId,
          callType: { not: null },
          ...repository.buildMessageDateWhere(input.from, input.to),
          conversation: conversationWhere,
        }

        const [workspaceSummary, assigneeBuckets] = await Promise.all([
          input.userId ? null : repository.getCallMetrics(baseWhere),
          repository.groupCallMetricsByAssignee({
            workspaceId: input.workspaceId,
            from: input.from,
            to: input.to,
            userId: input.userId,
            scope: orgScope,
          }),
        ])

        const emptyMetrics = { total: 0, incoming: 0, outgoing: 0, missed: 0, durationSum: 0, durationCount: 0 }
        const toCallMetrics = (metrics: CallEmployeeAccumulator) => ({
          total: metrics.total,
          incoming: metrics.incoming,
          outgoing: metrics.outgoing,
          missed: metrics.missed,
          avgDurationSeconds:
            metrics.durationCount > 0 ? Math.round(metrics.durationSum / metrics.durationCount) : 0,
          totalDurationSeconds: metrics.durationSum,
        })

        const byUser = new Map<string, CallEmployeeAccumulator>()
        for (const bucket of assigneeBuckets) {
          const current = byUser.get(bucket.userId) ?? { ...emptyMetrics }
          const count = Number(bucket.count)
          current.total += count
          const metric = toCallMetricBucket(bucket.callType)
          if (metric) current[metric] += count
          current.durationSum += Number(bucket.durationSum)
          current.durationCount += Number(bucket.durationCount)
          byUser.set(bucket.userId, current)
        }

        const userIds = [...byUser.keys()]
        const users = userIds.length > 0 ? await repository.findUsersByIds(userIds) : []
        const userById = new Map(users.map((user) => [user.id, user]))

        const employees = userIds.map((userId) => {
          const metrics = byUser.get(userId) as CallEmployeeAccumulator
          const user = userById.get(userId)
          return {
            userId,
            userName: user?.name || user?.email || "Noma'lum",
            ...toCallMetrics(metrics),
          }
        })

        return {
          // Bitta xodim kesimida jami ham suhbat egasi emas, qo'ng'iroq operatori bo'yicha — qatori bilan bir xil.
          summary: workspaceSummary ?? toCallMetrics(byUser.get(input.userId ?? "") ?? emptyMetrics),
          employees: employees.sort((left, right) => right.total - left.total),
        }
      }
    )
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
    const ownerId = input.canViewAllDeals ? undefined : input.userId
    const currency = await getWorkspaceDefaultCurrency(input.workspaceId)

    return withAnalyticsCache(
      {
        kind: "funnel",
        workspaceId: input.workspaceId,
        scopeKey: analyticsOwnerScopeKey(ownerId),
        params: [
          currency,
          input.pipelineId,
          input.period,
          (scopedOrgUnitIds ?? []).join(","),
          input.departmentId,
          input.includeLegacyUnscoped ? 1 : 0,
        ],
      },
      async () => {
        const pipelines = await repository.findFunnelPipelinesWithStages({
          workspaceId: input.workspaceId,
          orgUnitIds: scopedOrgUnitIds,
          departmentId: input.departmentId,
          includeLegacyUnscoped: input.includeLegacyUnscoped,
        })

        // Tanlangan voronka topilmasa ham ro'yxat to'liq qaytadi: foydalanuvchi boshqasini tanlay oladi.
        const pipelineOptions = pipelines.map((pipeline) => ({ id: pipeline.id, name: pipeline.name }))
        const targetPipeline = input.pipelineId
          ? pipelines.find((pipeline) => pipeline.id === input.pipelineId) ?? null
          : pipelines[0] ?? null

        if (!targetPipeline) {
          return {
            funnel: [],
            pipeline: null,
            pipelines: pipelineOptions,
            totalDeals: 0,
            currency,
            otherCurrencyDealCount: 0,
          }
        }

        const stageIds = targetPipeline.stages.map((stage) => stage.id)
        const baseWhere: Prisma.DealWhereInput = {
          workspaceId: input.workspaceId,
          stageId: { in: stageIds },
          deletedAt: null,
          ...(ownerId ? { ownerId } : {}),
          ...getDateFilter(input.period),
        }

        // 4 ta GROUP BY so'rovi (bosqichlar soniga bog'liq emas). Bo'sh `in: []`
        // Prisma tomonidan bo'sh natija sifatida qayta ishlanadi.
        const [totalRows, wonRows, lostRows, valueRows] = await Promise.all([
          repository.groupDealCountsByStage(baseWhere),
          repository.groupDealCountsByStage({ ...baseWhere, AND: [buildWonDealWhere()] }),
          repository.groupDealCountsByStage({ ...baseWhere, AND: [buildLostDealWhere()] }),
          repository.groupDealValueByStage({ ...baseWhere, AND: [buildCurrencyWhere(currency)] }),
        ])

        const totalByStage = toStageCountMap(totalRows)
        const wonByStage = toStageCountMap(wonRows)
        const lostByStage = toStageCountMap(lostRows)
        const valueByStage = new Map(
          valueRows.map((row) => [row.stageId, Number(row._sum.valueCents ?? 0)])
        )
        const dealsInCurrency = valueRows.reduce((sum, row) => sum + row._count._all, 0)

        const stageCounts = targetPipeline.stages.map((stage) => {
          const total = totalByStage.get(stage.id) ?? 0
          const won = wonByStage.get(stage.id) ?? 0
          const lost = lostByStage.get(stage.id) ?? 0

          return {
            stageId: stage.id,
            stageName: stage.name,
            color: stage.color || "#6366f1",
            count: total,
            won,
            lost,
            active: Math.max(0, total - won - lost),
            valueCents: valueByStage.get(stage.id) ?? 0,
          }
        })

        const totalDeals = stageCounts.reduce((sum, item) => sum + item.count, 0)

        return {
          funnel: stageCounts.map((stage) => ({
            ...stage,
            percentage: totalDeals > 0 ? Math.round((stage.count / totalDeals) * 10_000) / 100 : 0,
            value: stage.valueCents / 100,
          })),
          pipeline: { id: targetPipeline.id, name: targetPipeline.name },
          pipelines: pipelineOptions,
          totalDeals,
          currency,
          otherCurrencyDealCount: Math.max(0, totalDeals - dealsInCurrency),
        }
      }
    )
  }

  /**
   * Savdo ko'rinishi. Pul summalari faqat workspace asosiy valyutasidagi
   * bitimlardan hisoblanadi; sonlar (dealCount, konversiya) barcha bitimlarni
   * qamraydi. Cheklangan foydalanuvchi uchun bitimlar ham, lidlar ham faqat
   * o'ziniki — konversiya bir xil scope'da hisoblanadi.
   */
  async getSalesOverview(input: {
    workspaceId: string
    period: "7d" | "30d" | "90d" | "365d"
    canViewAllDeals: boolean
    userId: string
  }) {
    const ownerId = input.canViewAllDeals ? undefined : input.userId
    const currency = await getWorkspaceDefaultCurrency(input.workspaceId)

    return withAnalyticsCache(
      {
        kind: "sales-overview",
        workspaceId: input.workspaceId,
        scopeKey: analyticsOwnerScopeKey(ownerId),
        params: [currency, input.period],
      },
      async () => {
        const now = Date.now()
        const periodStart = getPeriodDate(input.period, now)
        const prevStart = new Date(periodStart.getTime() - (now - periodStart.getTime()))

        const [wonDeals, prevWon, activeDeals, newLeads, wonNewLeads] = await Promise.all([
          repository.findWonDealsOverview(input.workspaceId, periodStart, ownerId),
          repository.aggregatePreviousWonDeals(input.workspaceId, prevStart, periodStart, ownerId, currency),
          repository.countOpenDeals(input.workspaceId, ownerId),
          repository.countNewLeads(input.workspaceId, periodStart, ownerId),
          repository.countWonNewLeads(input.workspaceId, periodStart, ownerId),
        ])

        let totalRevenueCents = 0
        let revenueDealCount = 0
        let otherCurrencyDealCount = 0

        const leaderboardMap = new Map<string, { name: string; revenue: number; deals: number }>()
        const pipelineBreakdownMap = new Map<string, { name: string; revenue: number; deals: number }>()

        for (const deal of wonDeals) {
          const inCurrency = isSameCurrency(deal.currency, currency)
          const revenue = inCurrency ? (deal.valueCents || 0) / 100 : 0
          if (inCurrency) {
            totalRevenueCents += deal.valueCents || 0
            revenueDealCount += 1
          } else {
            otherCurrencyDealCount += 1
          }

          if (deal.ownerId) {
            const existing =
              leaderboardMap.get(deal.ownerId) ??
              {
                name: deal.owner?.name || deal.owner?.email || "?",
                revenue: 0,
                deals: 0,
              }
            existing.revenue += revenue
            existing.deals += 1
            leaderboardMap.set(deal.ownerId, existing)
          }

          if (deal.pipeline) {
            const existing =
              pipelineBreakdownMap.get(deal.pipeline.id) ??
              {
                name: deal.pipeline.name,
                revenue: 0,
                deals: 0,
              }
            existing.revenue += revenue
            existing.deals += 1
            pipelineBreakdownMap.set(deal.pipeline.id, existing)
          }
        }

        const totalRevenue = totalRevenueCents / 100
        const prevRevenue = Number(prevWon._sum.valueCents ?? 0) / 100
        const revenueGrowth = prevRevenue > 0 ? ((totalRevenue - prevRevenue) / prevRevenue) * 100 : 0
        const avgDealValue = revenueDealCount > 0 ? totalRevenue / revenueDealCount : 0

        const leaderboard = [...leaderboardMap.entries()]
          .map(([userId, data]) => ({ userId, ...data, revenue: roundTo(data.revenue, 2) }))
          .sort((left, right) => right.revenue - left.revenue)
          .slice(0, 10)

        const conversionRate = newLeads > 0 ? (wonNewLeads / newLeads) * 100 : 0

        return {
          summary: {
            totalRevenue: roundTo(totalRevenue, 2),
            revenueGrowth: roundTo(revenueGrowth, 1),
            dealCount: wonDeals.length,
            avgDealValue: Math.round(avgDealValue),
            activeDeals,
            newLeads,
            conversionRate: roundTo(conversionRate, 1),
          },
          leaderboard,
          pipelineBreakdown: [...pipelineBreakdownMap.values()]
            .map((row) => ({ ...row, revenue: roundTo(row.revenue, 2) }))
            .sort((left, right) => right.revenue - left.revenue),
          period: input.period,
          currency,
          otherCurrencyDealCount,
        }
      }
    )
  }

  /**
   * Savdo tezligi: yutilgan bitimlarning o'rtacha yopilish vaqti (tanlangan
   * davr, standart — so'nggi 12 oy) va ochiq bitimlarning bosqichdagi vaqti.
   * Hammasi SQL agregatlari bilan hisoblanadi.
   */
  async getSalesVelocityBoard(input: {
    workspaceId: string
    canViewAllDeals: boolean
    userId: string
    timeZone: string
    from?: Date
    to?: Date
  }) {
    const ownerId = input.canViewAllDeals ? undefined : input.userId
    const period = resolveAnalyticsPeriod({ from: input.from, to: input.to }, normalizeTimeZone(input.timeZone))

    return withAnalyticsCache(
      {
        kind: "velocity",
        workspaceId: input.workspaceId,
        scopeKey: analyticsOwnerScopeKey(ownerId),
        params: [period.from.toISOString(), period.to?.toISOString()],
      },
      async () => {
        const stages = await repository.findVelocityStages(input.workspaceId)

        const wonStageIds: string[] = []
        const visibleStages: Array<{ id: string; name: string; pipelineName: string }> = []

        for (const stage of stages) {
          const effectiveType = getEffectiveStageType(stage.stageType, stage.name)
          if (effectiveType === StageType.WON) {
            wonStageIds.push(stage.id)
          }
          if (effectiveType === StageType.NORMAL && !stage.deletedAt && stage.pipelineName !== null) {
            visibleStages.push({ id: stage.id, name: stage.name, pipelineName: stage.pipelineName })
          }
        }

        const openStageIds = visibleStages.map((stage) => stage.id)
        // Bir nechta voronkada bir xil nomli bosqichlar bo'ladi: voronka nomisiz ularni ajratib bo'lmaydi.
        const showPipelineName = new Set(visibleStages.map((stage) => stage.pipelineName)).size > 1

        const hasOpenStages = openStageIds.length > 0
        const [wonCycleRows, stageSummaryRows, stageDealRows] = await Promise.all([
          repository.aggregateWonDealCycle({
            workspaceId: input.workspaceId,
            wonStageIds,
            ownerId,
            closedFrom: period.from,
            closedTo: period.to,
          }),
          hasOpenStages
            ? repository.aggregateOpenDealsByStage({ workspaceId: input.workspaceId, openStageIds, ownerId })
            : Promise.resolve([] as repository.VelocityStageSummaryRow[]),
          hasOpenStages
            ? repository.findOldestOpenDealsByStage({
                workspaceId: input.workspaceId,
                openStageIds,
                ownerId,
                perStage: VELOCITY_DEALS_PER_STAGE,
              })
            : Promise.resolve([] as repository.VelocityStageDealRow[]),
        ])

        const wonCycle = wonCycleRows[0]
        const averageVelocityDays =
          // Baza va ilova soati bir necha ms farq qilsa, manfiy chiqib "-0.0 kun" ko'rinardi
          wonCycle && Number(wonCycle.count) > 0 ? Math.max(0, Number(wonCycle.avgSeconds) / SECONDS_PER_DAY) : null

        const summaryByStage = new Map(stageSummaryRows.map((row) => [row.stageId, row]))
        const dealsByStage = new Map<string, Array<{ id: string; title: string; daysInStage: number }>>()
        for (const deal of stageDealRows) {
          const list = dealsByStage.get(deal.stageId) ?? []
          list.push({
            id: deal.id,
            title: deal.title || `Bitim ${deal.id.slice(0, 8)}`,
            daysInStage: roundTo(Math.max(0, Number(deal.ageSeconds) / SECONDS_PER_DAY), 1),
          })
          dealsByStage.set(deal.stageId, list)
        }

        const stageStats = visibleStages.map((stage) => {
          const summary = summaryByStage.get(stage.id)
          const dealCount = summary ? Number(summary.dealCount) : 0
          const deals = [...(dealsByStage.get(stage.id) ?? [])]
            .sort((left, right) => right.daysInStage - left.daysInStage)
            .slice(0, VELOCITY_DEALS_PER_STAGE)

          return {
            stageId: stage.id,
            stageName: showPipelineName ? `${stage.pipelineName} / ${stage.name}` : stage.name,
            avgDaysInStage: dealCount > 0 ? Math.max(0, Number(summary?.avgSeconds ?? 0) / SECONDS_PER_DAY) : 0,
            dealCount,
            deals,
          }
        })

        return {
          averageVelocityDays,
          stageStats,
          period: {
            from: period.from.toISOString(),
            to: period.to ? period.to.toISOString() : null,
          },
        }
      }
    )
  }

  /**
   * ROI paneli.
   *
   * - Davr: berilgan from/to, aks holda so'nggi 12 oy (yutilgan bitimlar
   *   `closedAt`, lidlar `createdAt`, xarajatlar davri kesishuvi bo'yicha).
   * - Valyuta: daromad va xarajat faqat workspace asosiy valyutasida
   *   jamlanadi; boshqa valyutadagi yozuvlar soni alohida qaytariladi.
   * - Scope: cheklangan foydalanuvchi (deals:view_all yo'q) uchun xarajatga
   *   asoslangan ko'rsatkichlar (spend/ROI/ROAS/CAC) yashiriladi — o'z
   *   daromadini butun workspace marketing xarajati bilan solishtirish
   *   noto'g'ri natija beradi va workspace xarajatlarini oshkor qiladi.
   *   Konversiya (lid → yutilgan bitim) bitimlar ham, lidlar ham to'liq
   *   ko'rinadigan bo'lsagina workspace bo'yicha, aks holda faqat o'ziniki.
   */
  async getRoiDashboard(input: {
    workspaceId: string
    canViewAllDeals: boolean
    canViewAllLeads: boolean
    userId: string
    timeZone: string
    from?: Date
    to?: Date
  }) {
    const dealOwnerScope = input.canViewAllDeals ? undefined : input.userId
    const conversionOwnerScope = input.canViewAllDeals && input.canViewAllLeads ? undefined : input.userId
    const spendVisible = input.canViewAllDeals
    const currency = await getWorkspaceDefaultCurrency(input.workspaceId)
    const timeZone = normalizeTimeZone(input.timeZone)
    const period = resolveAnalyticsPeriod({ from: input.from, to: input.to }, timeZone)

    return withAnalyticsCache(
      {
        kind: "roi",
        workspaceId: input.workspaceId,
        scopeKey: `deals-${analyticsOwnerScopeKey(dealOwnerScope)}|leads-${analyticsOwnerScopeKey(conversionOwnerScope)}`,
        params: [currency, period.from.toISOString(), period.to?.toISOString()],
      },
      async () => {
        // Xarajat davri UTC kun chegaralari bilan saqlanadi: aks holda oldingi oy xarajati ham davrga tushib qoladi.
        const spendInput = {
          currency,
          from: toZonedWallClock(period.from, timeZone),
          to: period.to && toZonedWallClock(period.to, timeZone),
        }

        const [leadSources, wonDeals, spendGroups, otherCurrencySpendCount, leads] = await Promise.all([
          repository.findLeadSources(input.workspaceId),
          repository.findWonDealsWithAttribution(input.workspaceId, {
            ownerId: dealOwnerScope,
            closedFrom: period.from,
            closedTo: period.to,
          }),
          spendVisible
            ? repository.groupMarketingSpendByUtmSource(input.workspaceId, spendInput)
            : Promise.resolve([] as MarketingSpendGroupRow[]),
          spendVisible
            ? repository.countMarketingSpendOutsideCurrency(input.workspaceId, spendInput)
            : Promise.resolve(0),
          repository.findLeadsWithAttribution(input.workspaceId, {
            ownerId: conversionOwnerScope,
            createdFrom: period.from,
            createdTo: period.to,
          }),
        ])

        const sourceById = new Map<string, SourceMeta>()
        const sourceBySlug = new Map<string, SourceMeta>()
        const sourceByName = new Map<string, SourceMeta>()

        for (const source of leadSources) {
          if (source.deletedAt) continue
          sourceById.set(source.id, source)
          sourceBySlug.set(normalizeSourceValue(source.slug), source)
          sourceByName.set(normalizeSourceValue(source.name), source)
        }
        // O'chirilgan manbaning daromadi, lidlari va xarajati o'z nomida qoladi; slug/nom to'qnashsa amaldagisi ustun.
        for (const source of leadSources) {
          if (!source.deletedAt) continue
          const slug = normalizeSourceValue(source.slug)
          const name = normalizeSourceValue(source.name)
          const meta = sourceBySlug.get(slug) ?? { ...source, name: `${source.name} (o'chirilgan)` }
          sourceById.set(source.id, meta)
          sourceBySlug.set(slug, meta)
          if (!sourceByName.has(name)) sourceByName.set(name, meta)
        }

        const resolveDealSource = (deal: (typeof wonDeals)[number]) =>
          resolveSource(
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

        const roiMap = new Map<string, RoiAggregateRow>()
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

        // Bir mijozning bir nechta bitimi bitta mijoz; kontaktsiz bitim alohida mijoz hisoblanadi.
        const customerIds = new Set<string>()
        const revenueCustomerIds = new Set<string>()
        let otherCurrencyDealCount = 0
        for (const deal of wonDeals) {
          const resolved = resolveDealSource(deal)
          const aggregate = ensureRoiRow(resolved.key, resolved.label)
          aggregate.dealCount += 1
          const customerId = deal.contactId ?? deal.id
          customerIds.add(customerId)

          if (isSameCurrency(deal.currency, currency)) {
            aggregate.revenue += (deal.valueCents || 0) / 100
            revenueCustomerIds.add(customerId)
          } else {
            otherCurrencyDealCount += 1
          }
        }

        for (const row of spendGroups as MarketingSpendGroupRow[]) {
          const resolved = resolveWithUtmOnly(row.utmSource, sourceBySlug, sourceByName)
          const aggregate = ensureRoiRow(resolved.key, resolved.label)
          aggregate.spend += (row._sum.amountCents || 0) / 100
        }

        const roiData = Array.from(roiMap.values())
          .map((row) => {
            const profit = row.revenue - row.spend
            const roi = row.spend > 0 ? (profit / row.spend) * 100 : 0
            return {
              ...row,
              profit: roundTo(profit, 2),
              roi: roundTo(roi, 2),
              revenue: roundTo(row.revenue, 2),
              spend: roundTo(row.spend, 2),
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

        // Konversiya uchun bitimlar lidlar bilan bir xil scope'da olinadi. Suratga faqat davrda kelgan
        // lidlardan yutilganlari kiradi: lidsiz yaratilgan bitimlar konversiyani 100% dan oshirmaydi.
        const leadIds = new Set(leads.map((lead) => lead.id))
        const wonLeadIds = new Set<string>()
        for (const deal of wonDeals) {
          if (conversionOwnerScope && deal.ownerId !== conversionOwnerScope) {
            continue
          }
          const resolved = resolveDealSource(deal)
          const aggregate = ensureLeadRow(resolved.key, resolved.label)
          aggregate.dealCount += 1
          if (deal.leadId && leadIds.has(deal.leadId)) wonLeadIds.add(deal.leadId)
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
              percentage: roundTo(percentage, 2),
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
        const newCustomers = customerIds.size
        const cac = newCustomers > 0 ? totalSpend / newCustomers : 0
        const ltv = revenueCustomerIds.size > 0 ? totalRevenue / revenueCustomerIds.size : 0

        return {
          roiData,
          leadSourceData,
          leadSourceMode: totalLeadCount > 0 ? "lead" : "deal",
          metrics: {
            totalRevenue: roundTo(totalRevenue, 2),
            totalSpend: roundTo(totalSpend, 2),
            totalProfit: roundTo(totalProfit, 2),
            overallRoi: roundTo(overallRoi, 2),
            roas: roundTo(roas, 2),
            cac: roundTo(cac, 2),
            ltv: roundTo(ltv, 2),
            newCustomers,
            totalLeads: totalLeadCount,
            conversionRate: totalLeadCount > 0 ? Math.round((wonLeadIds.size / totalLeadCount) * 10_000) / 100 : 0,
          },
          currency,
          otherCurrencyDealCount,
          otherCurrencySpendCount,
          spendVisible,
          period: {
            from: period.from.toISOString(),
            to: period.to ? period.to.toISOString() : null,
          },
        }
      }
    )
  }
}

export const analyticsApiService = new AnalyticsApiService()
