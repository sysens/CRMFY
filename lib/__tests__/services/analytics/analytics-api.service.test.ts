import { beforeEach, describe, expect, it, vi } from "vitest"

const buildConversationWhere = vi.fn()
const buildMessageDateWhere = vi.fn()
const getCallMetrics = vi.fn()
const groupCallMetricsByAssignee = vi.fn()
const findUsersByIds = vi.fn()
const findFunnelPipelinesWithStages = vi.fn()
const groupDealCountsByStage = vi.fn()
const groupDealValueByStage = vi.fn()
const groupHeatmapMessageBuckets = vi.fn()
const groupHeatmapTimelineBuckets = vi.fn()
const findWonDealsOverview = vi.fn()
const aggregatePreviousWonDeals = vi.fn()
const countOpenDeals = vi.fn()
const countNewLeads = vi.fn()
const findVelocityStages = vi.fn()
const aggregateWonDealCycle = vi.fn()
const aggregateOpenDealsByStage = vi.fn()
const findOldestOpenDealsByStage = vi.fn()
const resolveMembershipOrgUnitId = vi.fn()
const listScopedOrgUnitIds = vi.fn()
const withSWRCache = vi.fn()
const getDashboardCacheVersion = vi.fn()

vi.mock("@/lib/server/services/analytics/analytics.repository", () => ({
  buildConversationWhere,
  buildMessageDateWhere,
  getCallMetrics,
  groupCallMetricsByAssignee,
  findUsersByIds,
  findFunnelPipelinesWithStages,
  groupDealCountsByStage,
  groupDealValueByStage,
  groupHeatmapMessageBuckets,
  groupHeatmapTimelineBuckets,
  findWonDealsOverview,
  aggregatePreviousWonDeals,
  countOpenDeals,
  countNewLeads,
  findVelocityStages,
  aggregateWonDealCycle,
  aggregateOpenDealsByStage,
  findOldestOpenDealsByStage,
  findLeadSources: vi.fn(),
  findWonDealsWithAttribution: vi.fn(),
  groupMarketingSpendByUtmSource: vi.fn(),
  countMarketingSpendOutsideCurrency: vi.fn(),
  findLeadsWithAttribution: vi.fn(),
}))

vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: {
    resolveMembershipOrgUnitId,
    listScopedOrgUnitIds,
  },
}))

vi.mock("@/lib/server/cache", () => ({
  withSWRCache,
  getDashboardCacheVersion,
}))

vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceDefaultCurrency: vi.fn(() => Promise.resolve("USD")),
  getWorkspaceTimeZone: vi.fn(() => Promise.resolve("Asia/Tashkent")),
}))

describe("analytics api service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    buildConversationWhere.mockReturnValue({ workspaceId: "ws-1" })
    buildMessageDateWhere.mockReturnValue({})
    resolveMembershipOrgUnitId.mockResolvedValue("org-root")
    listScopedOrgUnitIds.mockResolvedValue(["org-root", "org-child"])
    getDashboardCacheVersion.mockResolvedValue(7)
    withSWRCache.mockImplementation((_key: string, _options: unknown, query: () => Promise<unknown>) => query())
  })

  it("builds call summary and employee breakdown with a single grouped query", async () => {
    getCallMetrics.mockResolvedValueOnce({
      total: 8,
      incoming: 3,
      outgoing: 4,
      missed: 1,
      avgDurationSeconds: 120,
      totalDurationSeconds: 960,
    })

    groupCallMetricsByAssignee.mockResolvedValueOnce([
      { userId: "user-1", callType: "incoming", count: 2, durationSum: 200, durationCount: 2 },
      { userId: "user-1", callType: "outgoing", count: 2, durationSum: 300, durationCount: 3 },
      { userId: "user-1", callType: "missed", count: 1, durationSum: 0, durationCount: 0 },
      { userId: "user-2", callType: "outgoing", count: 7, durationSum: 70, durationCount: 7 },
    ])

    findUsersByIds.mockResolvedValueOnce([
      { id: "user-1", name: "Ali", email: "ali@example.com" },
      { id: "user-2", name: null, email: "vali@example.com" },
    ])

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const from = new Date("2026-04-01T00:00:00.000Z")
    const to = new Date("2026-04-22T23:59:59.999Z")
    const result = await analyticsApiService.getCallAnalytics({
      workspaceId: "ws-1",
      from,
      to,
      userId: "user-1",
      orgUnitId: "org-root",
      departmentId: "dep-1",
      includeLegacyUnscoped: true,
    })

    expect(buildMessageDateWhere).toHaveBeenCalledWith(from, to)
    expect(groupCallMetricsByAssignee).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      from,
      to,
      userId: "user-1",
      scope: {
        orgUnitIds: ["org-root", "org-child"],
        departmentId: "dep-1",
        includeLegacyUnscoped: true,
      },
    })
    expect(getCallMetrics).toHaveBeenCalledTimes(1)
    expect(result.summary).toEqual({
      total: 8,
      incoming: 3,
      outgoing: 4,
      missed: 1,
      avgDurationSeconds: 120,
      totalDurationSeconds: 960,
    })
    expect(result.employees).toEqual([
      {
        userId: "user-2",
        userName: "vali@example.com",
        total: 7,
        incoming: 0,
        outgoing: 7,
        missed: 0,
        avgDurationSeconds: 10,
        totalDurationSeconds: 70,
      },
      {
        userId: "user-1",
        userName: "Ali",
        total: 5,
        incoming: 2,
        outgoing: 2,
        missed: 1,
        avgDurationSeconds: 100,
        totalDurationSeconds: 500,
      },
    ])

    const cacheKey = withSWRCache.mock.calls[0]?.[0] as string
    expect(cacheKey).toContain("analytics:calls:v1:ws-1:7:own-user-1")
  })

  it("computes funnel counts with grouped queries and sums only default-currency value", async () => {
    findFunnelPipelinesWithStages.mockResolvedValue([
      {
        id: "pipe-1",
        name: "Sales",
        stages: [
          { id: "stage-1", name: "New", color: "#111111", order: 1 },
          { id: "stage-2", name: "Qualified", color: "#222222", order: 2 },
        ],
      },
    ])

    groupDealCountsByStage
      .mockResolvedValueOnce([
        { stageId: "stage-1", _count: { _all: 10 } },
        { stageId: "stage-2", _count: { _all: 5 } },
      ])
      .mockResolvedValueOnce([
        { stageId: "stage-1", _count: { _all: 3 } },
        { stageId: "stage-2", _count: { _all: 2 } },
      ])
      .mockResolvedValueOnce([
        { stageId: "stage-1", _count: { _all: 2 } },
        { stageId: "stage-2", _count: { _all: 1 } },
      ])

    groupDealValueByStage.mockResolvedValueOnce([
      { stageId: "stage-1", _count: { _all: 9 }, _sum: { valueCents: 200000 } },
      { stageId: "stage-2", _count: { _all: 5 }, _sum: { valueCents: 120000 } },
    ])

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const result = await analyticsApiService.getFunnelAnalytics({
      workspaceId: "ws-1",
      pipelineId: "pipe-1",
      period: "30d",
      orgUnitId: "org-root",
      departmentId: "dep-1",
      includeLegacyUnscoped: true,
      canViewAllDeals: true,
      userId: "user-1",
    })

    expect(groupDealCountsByStage).toHaveBeenCalledTimes(3)
    const wonWhere = groupDealCountsByStage.mock.calls[1]?.[0] as { AND: unknown[] }
    expect(JSON.stringify(wonWhere.AND)).toContain("stageType")
    const valueWhere = groupDealValueByStage.mock.calls[0]?.[0] as { AND: unknown[] }
    expect(valueWhere.AND).toEqual([{ currency: { in: ["USD"] } }])

    expect(result.totalDeals).toBe(15)
    expect(result.currency).toBe("USD")
    expect(result.otherCurrencyDealCount).toBe(1)
    expect(result.funnel).toEqual([
      expect.objectContaining({
        stageId: "stage-1",
        count: 10,
        won: 3,
        lost: 2,
        active: 5,
        percentage: 66.67,
        value: 2000,
      }),
      expect.objectContaining({
        stageId: "stage-2",
        count: 5,
        won: 2,
        lost: 1,
        active: 2,
        percentage: 33.33,
        value: 1200,
      }),
    ])
  })

  it("maps SQL heatmap buckets (DOW 0 = Sunday) to Monday-first grid and skips timeline for limited users", async () => {
    groupHeatmapMessageBuckets.mockResolvedValueOnce([
      { dow: 1, hour: 9, count: 4 }, // Dushanba
      { dow: 0, hour: 23, count: 2 }, // Yakshanba
    ])

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const result = await analyticsApiService.getActivityHeatmap({
      workspaceId: "ws-1",
      canViewAllDeals: false,
      userId: "user-1",
      timeZone: "Asia/Tashkent",
    })

    expect(groupHeatmapMessageBuckets).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1", timeZone: "Asia/Tashkent", scopeUserId: "user-1" })
    )
    expect(groupHeatmapTimelineBuckets).not.toHaveBeenCalled()
    expect(result).toHaveLength(7 * 24)
    expect(result.find((cell) => cell.day === 0 && cell.hour === 9)?.count).toBe(4)
    expect(result.find((cell) => cell.day === 6 && cell.hour === 23)?.count).toBe(2)
    expect(result.reduce((sum, cell) => sum + cell.count, 0)).toBe(6)
  })

  it("adds timeline buckets for full-access users and falls back to UTC on timezone errors", async () => {
    groupHeatmapMessageBuckets
      .mockRejectedValueOnce(new Error('time zone "Foo/Bar" not recognized'))
      .mockResolvedValueOnce([{ dow: 3, hour: 10, count: 1 }])
    groupHeatmapTimelineBuckets
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ dow: 3, hour: 10, count: 2 }])

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const result = await analyticsApiService.getActivityHeatmap({
      workspaceId: "ws-1",
      canViewAllDeals: true,
      userId: "user-1",
      timeZone: "Asia/Tashkent",
    })

    expect(groupHeatmapMessageBuckets).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeZone: "UTC", scopeUserId: undefined })
    )
    // DOW 3 (Chorshanba) → index 2
    expect(result.find((cell) => cell.day === 2 && cell.hour === 10)?.count).toBe(3)
  })

  it("sums sales overview revenue only in default currency and scopes leads like deals", async () => {
    findWonDealsOverview.mockResolvedValueOnce([
      {
        id: "d1",
        valueCents: 10000,
        currency: "USD",
        closedAt: new Date(),
        ownerId: "user-1",
        owner: { id: "user-1", name: "Ali", email: "ali@example.com" },
        pipeline: { id: "p1", name: "Sales" },
      },
      {
        id: "d2",
        valueCents: 5000000,
        currency: "UZS",
        closedAt: new Date(),
        ownerId: "user-1",
        owner: { id: "user-1", name: "Ali", email: "ali@example.com" },
        pipeline: { id: "p1", name: "Sales" },
      },
    ])
    aggregatePreviousWonDeals.mockResolvedValueOnce({ _sum: { valueCents: 5000 } })
    countOpenDeals.mockResolvedValueOnce(3)
    countNewLeads.mockResolvedValueOnce(4)

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const result = await analyticsApiService.getSalesOverview({
      workspaceId: "ws-1",
      period: "30d",
      canViewAllDeals: false,
      userId: "user-1",
    })

    expect(countNewLeads).toHaveBeenCalledWith("ws-1", expect.any(Date), "user-1")
    expect(countOpenDeals).toHaveBeenCalledWith("ws-1", "user-1")
    expect(result.currency).toBe("USD")
    expect(result.otherCurrencyDealCount).toBe(1)
    expect(result.summary).toEqual(
      expect.objectContaining({
        totalRevenue: 100,
        revenueGrowth: 100,
        dealCount: 2,
        avgDealValue: 100,
        activeDeals: 3,
        newLeads: 4,
        conversionRate: 50,
      })
    )
    expect(result.leaderboard).toEqual([{ userId: "user-1", name: "Ali", revenue: 100, deals: 2 }])
  })

  it("computes velocity from SQL aggregates using won/open stage classification", async () => {
    findVelocityStages.mockResolvedValueOnce([
      { id: "s-new", name: "Yangi", stageType: "normal", deletedAt: null },
      { id: "s-won", name: "Yutildi", stageType: "normal", deletedAt: null },
      { id: "s-lost", name: "Lost", stageType: "lost", deletedAt: null },
      { id: "s-old", name: "Closed Won (eski)", stageType: "normal", deletedAt: new Date() },
    ])
    aggregateWonDealCycle.mockResolvedValueOnce([{ count: 2, avgSeconds: 3 * 86_400 }])
    aggregateOpenDealsByStage.mockResolvedValueOnce([{ stageId: "s-new", dealCount: 2, avgSeconds: 2 * 86_400 }])
    findOldestOpenDealsByStage.mockResolvedValueOnce([
      { id: "deal-aaaaaaaaaa", title: "", stageId: "s-new", ageSeconds: 1 * 86_400 },
      { id: "deal-b", title: "Katta bitim", stageId: "s-new", ageSeconds: 3 * 86_400 },
    ])

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const result = await analyticsApiService.getSalesVelocityBoard({
      workspaceId: "ws-1",
      canViewAllDeals: true,
      userId: "user-1",
      timeZone: "UTC",
      from: new Date("2026-01-01T00:00:00.000Z"),
    })

    expect(aggregateWonDealCycle).toHaveBeenCalledWith(
      expect.objectContaining({
        wonStageIds: ["s-won", "s-old"],
        ownerId: undefined,
        closedFrom: new Date("2026-01-01T00:00:00.000Z"),
      })
    )
    expect(aggregateOpenDealsByStage).toHaveBeenCalledWith(
      expect.objectContaining({ openStageIds: ["s-new"] })
    )
    expect(result.averageVelocityDays).toBe(3)
    expect(result.stageStats.map((stage) => stage.stageId)).toEqual(["s-new", "s-won", "s-lost"])
    expect(result.stageStats[0]).toEqual({
      stageId: "s-new",
      stageName: "Yangi",
      avgDaysInStage: 2,
      dealCount: 2,
      deals: [
        { id: "deal-b", title: "Katta bitim", daysInStage: 3 },
        { id: "deal-aaaaaaaaaa", title: "Bitim deal-aaa", daysInStage: 1 },
      ],
    })
    expect(result.period).toEqual({ from: "2026-01-01T00:00:00.000Z", to: null })
  })
})
