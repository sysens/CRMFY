import type { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const queryRaw = vi.fn()
const findPipelines = vi.fn()
const findStages = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    $queryRaw: queryRaw,
    pipeline: { findMany: findPipelines },
    stage: { findMany: findStages },
  },
}))

function lastSql(): Prisma.Sql {
  const sql = queryRaw.mock.calls.at(-1)?.[0] as Prisma.Sql | undefined
  if (!sql) throw new Error("$queryRaw was not called")
  return sql
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

describe("analytics repository raw SQL", () => {
  beforeEach(() => {
    queryRaw.mockReset()
    queryRaw.mockResolvedValue([])
  })

  it("builds the conversation org-scope clause with parameters only", async () => {
    const { buildConversationScopeSql } = await import("@/lib/server/services/analytics/analytics.repository")

    expect(buildConversationScopeSql("ws-1").sql).toBe("")

    const scoped = buildConversationScopeSql("ws-1", {
      orgUnitIds: ["org-a", "", "org-b"],
      departmentId: "dep-1",
      includeLegacyUnscoped: true,
    })
    const text = normalize(scoped.sql)

    expect(text.startsWith("AND (")).toBe(true)
    expect(text).toContain('c."orgUnitId" IN (?,?)')
    expect(text).toContain('c."orgUnitId" IS NULL AND EXISTS ( SELECT 1 FROM "WorkspaceMember" wm')
    expect(text).toContain('wm."departmentId" = ?')
    expect(text.match(/ OR /g)?.length).toBe(2)
    expect(scoped.values).toEqual(["org-a", "org-b", "ws-1", "org-a", "org-b", "ws-1", "dep-1"])
  })

  it("groups heatmap messages by local weekday/hour without interpolating user input", async () => {
    const { groupHeatmapMessageBuckets } = await import("@/lib/server/services/analytics/analytics.repository")
    const rangeStart = new Date("2026-09-01T00:00:00.000Z")

    await groupHeatmapMessageBuckets({
      workspaceId: "ws-1",
      rangeStart,
      timeZone: "Asia/Tashkent'; DROP TABLE x; --",
      scopeUserId: "user-1",
    })

    const sql = lastSql()
    const text = normalize(sql.sql)
    expect(text).toContain(`EXTRACT(DOW FROM ((m."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ?::text))::int AS "dow"`)
    expect(text).toContain('FROM "Message" m')
    expect(text).toContain('JOIN "ChannelAccount" ca')
    expect(text).toContain('FROM "ChannelAccountMember" cam')
    expect(text).toContain("GROUP BY 1, 2")
    expect(text).not.toContain("DROP TABLE")
    expect(sql.values).toContain("Asia/Tashkent'; DROP TABLE x; --")
    expect(sql.values).toContain(rangeStart.toISOString())
    expect(sql.values).toContain("user-1")
  })

  it("keeps the ringing time of missed calls out of the operators' talk time", async () => {
    const { groupCallMetricsByAssignee } = await import("@/lib/server/services/analytics/analytics.repository")

    await groupCallMetricsByAssignee({ workspaceId: "ws-1" })

    const filters = normalize(lastSql().sql).match(/FILTER \(WHERE [^)]*\)/g)
    expect(filters).toHaveLength(2)
    for (const filter of filters ?? []) expect(filter).toContain(`m."callType" <> 'missed'`)
  })

  it("skips conversation joins for full-access heatmaps", async () => {
    const { groupHeatmapMessageBuckets } = await import("@/lib/server/services/analytics/analytics.repository")

    await groupHeatmapMessageBuckets({
      workspaceId: "ws-1",
      rangeStart: new Date("2026-09-01T00:00:00.000Z"),
      timeZone: "UTC",
    })

    const text = normalize(lastSql().sql)
    expect(text).not.toContain('JOIN "Conversation"')
    expect(text).toContain('WHERE m."workspaceId" = ?')
  })

  it("groups call metrics by assignee in one query", async () => {
    const { groupCallMetricsByAssignee } = await import("@/lib/server/services/analytics/analytics.repository")

    await groupCallMetricsByAssignee({
      workspaceId: "ws-1",
      from: new Date("2026-04-01T00:00:00.000Z"),
      userId: "user-1",
      scope: { orgUnitIds: ["org-a"], departmentId: "dep-1" },
    })

    const sql = lastSql()
    const text = normalize(sql.sql)
    // Suhbat boshqa bo'limga o'tsa ham operator o'z qo'ng'irog'ini ko'raveradi
    expect(text).toContain('WHERE wm."userId" = COALESCE(uc."ownerUserId", c."assignedUserId") AND wm."workspaceId" = ?')
    // Utel qo'ng'irog'i suhbatning hozirgi egasiga emas, qabul qilgan operatorga yoziladi
    expect(text).toContain('SELECT COALESCE(uc."ownerUserId", c."assignedUserId") AS "userId", m."callType"')
    expect(text).toContain('LEFT JOIN "Call" uc ON uc."workspaceId" = m."workspaceId"')
    expect(text).toContain('uc."utelCallId" = SUBSTRING(m."externalMessageId" FROM 6)')
    expect(text).toContain("GROUP BY 1, 2")
    expect(text).toContain('AND m."createdAt" >= (?::timestamptz AT TIME ZONE \'UTC\')')
    expect(text).not.toContain('m."createdAt" <=')
    expect(text).toContain('AND COALESCE(uc."ownerUserId", c."assignedUserId") = ?')
    expect(text).toContain('c."orgUnitId" IN (?)')
    expect(sql.values).toEqual(["ws-1", "ws-1", "2026-04-01T00:00:00.000Z", "user-1", "org-a", "ws-1", "dep-1"])
  })

  it("offers only live deal pipelines to the funnel and the velocity chart", async () => {
    const { findFunnelPipelinesWithStages, findVelocityStages } = await import(
      "@/lib/server/services/analytics/analytics.repository"
    )
    findPipelines.mockResolvedValue([{ id: "p-deals", name: "Savdo" }])
    findStages.mockResolvedValue([
      { id: "s-1", pipelineId: "p-deals" },
      { id: "s-2", pipelineId: "p-leads" },
    ])

    await findFunnelPipelinesWithStages({ workspaceId: "ws-1" })
    const stages = await findVelocityStages("ws-1")

    for (const [{ where }] of findPipelines.mock.calls) {
      expect(where).toEqual({
        workspaceId: "ws-1",
        deletedAt: null,
        entityType: "deals",
        NOT: { name: { startsWith: "__crmfy_" } },
      })
    }
    expect(stages.map((stage) => stage.pipelineName)).toEqual(["Savdo", null])
  })

  it("treats deals in won-type stages as won for velocity and handles empty stage lists", async () => {
    const { aggregateWonDealCycle } = await import("@/lib/server/services/analytics/analytics.repository")

    await aggregateWonDealCycle({
      workspaceId: "ws-1",
      wonStageIds: [],
      closedFrom: new Date("2026-01-01T00:00:00.000Z"),
    })
    expect(normalize(lastSql().sql)).toContain(`AND d."status" = 'won'`)

    await aggregateWonDealCycle({
      workspaceId: "ws-1",
      wonStageIds: ["s-won"],
      ownerId: "user-1",
      closedFrom: new Date("2026-01-01T00:00:00.000Z"),
      closedTo: new Date("2026-02-01T00:00:00.000Z"),
    })
    const sql = lastSql()
    const text = normalize(sql.sql)
    expect(text).toContain(`(d."status" = 'won' OR d."stageId" IN (?))`)
    expect(text).toContain('AND d."ownerId" = ?')
    expect(text).toContain('AND d."closedAt" <= (?::timestamptz AT TIME ZONE \'UTC\')')
    expect(sql.values).toEqual([
      "ws-1",
      "2026-01-01T00:00:00.000Z",
      "2026-02-01T00:00:00.000Z",
      "s-won",
      "user-1",
    ])
  })
})
