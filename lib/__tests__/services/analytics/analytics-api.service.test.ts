import { beforeEach, describe, expect, it, vi } from "vitest"

const buildConversationWhere = vi.fn()
const buildMessageDateWhere = vi.fn()
const getCallMetrics = vi.fn()
const findAssignedConversationUsers = vi.fn()
const findFunnelPipelinesWithStages = vi.fn()
const countDealsByStage = vi.fn()
const aggregateDealValue = vi.fn()
const resolveMembershipOrgUnitId = vi.fn()
const listScopedOrgUnitIds = vi.fn()

vi.mock("@/lib/server/services/analytics/analytics.repository", () => ({
  buildConversationWhere,
  buildMessageDateWhere,
  getCallMetrics,
  findAssignedConversationUsers,
  findFunnelPipelinesWithStages,
  countDealsByStage,
  aggregateDealValue,
  findHeatmapMessages: vi.fn(),
  findHeatmapTimelineEvents: vi.fn(),
  findWonDealsOverview: vi.fn(),
  aggregatePreviousWonDeals: vi.fn(),
  countOpenDeals: vi.fn(),
  countNewLeads: vi.fn(),
  findVelocityWonDeals: vi.fn(),
  findVelocityOpenDeals: vi.fn(),
  findVelocityStages: vi.fn(),
  findLeadSources: vi.fn(),
  findWonDealsWithAttribution: vi.fn(),
  groupMarketingSpendByUtmSource: vi.fn(),
  findLeadsWithAttribution: vi.fn(),
}))

vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: {
    resolveMembershipOrgUnitId,
    listScopedOrgUnitIds,
  },
}))

describe("analytics api service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    buildConversationWhere.mockReturnValue({ workspaceId: "ws-1" })
    buildMessageDateWhere.mockReturnValue({})
    resolveMembershipOrgUnitId.mockResolvedValue("org-root")
    listScopedOrgUnitIds.mockResolvedValue(["org-root", "org-child"])
  })

  it("builds call summary and employee breakdown from the canonical call source", async () => {
    getCallMetrics
      .mockResolvedValueOnce({
        total: 8,
        incoming: 3,
        outgoing: 4,
        missed: 1,
        avgDurationSeconds: 120,
        totalDurationSeconds: 960,
      })
      .mockResolvedValueOnce({
        total: 5,
        incoming: 2,
        outgoing: 2,
        missed: 1,
        avgDurationSeconds: 100,
        totalDurationSeconds: 500,
      })

    findAssignedConversationUsers.mockResolvedValue([
      {
        assignedUserId: "user-1",
        assignedUser: {
          id: "user-1",
          name: "Ali",
          email: "ali@example.com",
        },
      },
    ])

    const { analyticsApiService } = await import("@/lib/server/services/analytics")
    const result = await analyticsApiService.getCallAnalytics({
      workspaceId: "ws-1",
      from: "2026-04-01",
      to: "2026-04-22",
      userId: "user-1",
      orgUnitId: "org-root",
      departmentId: "dep-1",
      includeLegacyUnscoped: true,
    })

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
  })

  it("computes funnel percentages from ordered stages", async () => {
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

    countDealsByStage
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)

    aggregateDealValue
      .mockResolvedValueOnce({ _sum: { valueCents: 200000 } })
      .mockResolvedValueOnce({ _sum: { valueCents: 120000 } })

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

    expect(result.totalDeals).toBe(15)
    expect(result.funnel).toEqual([
      expect.objectContaining({
        stageId: "stage-1",
        count: 10,
        won: 3,
        lost: 2,
        percentage: 66.67,
        value: 2000,
      }),
      expect.objectContaining({
        stageId: "stage-2",
        count: 5,
        won: 2,
        lost: 1,
        percentage: 33.33,
        value: 1200,
      }),
    ])
  })
})
