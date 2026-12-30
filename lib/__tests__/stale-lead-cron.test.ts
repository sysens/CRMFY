import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const findStages = vi.fn()
const findDeals = vi.fn()
const createManyNotifications = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    stage: {
      findMany: findStages,
    },
    deal: {
      findMany: findDeals,
    },
    notification: {
      createManyAndReturn: createManyNotifications,
    },
  },
}))

vi.mock("@/lib/server/cron-auth", () => ({
  verifyCronAuth: vi.fn(() => null),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

describe("GET /api/cron/check-stale-leads", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("writes a deterministic dedupe key for stale deal notifications", async () => {
    // 1) distinct workspace'lar, 2) workspace bosqichlari
    findStages
      .mockResolvedValueOnce([{ workspaceId: "ws-1" }])
      .mockResolvedValueOnce([
        {
          id: "stage-1",
          name: "Contacted",
          maxInactiveDays: 3,
        },
      ])
    findDeals.mockResolvedValueOnce([
      {
        id: "deal-1",
        title: "Deal 1",
        stageId: "stage-1",
        stageChangedAt: new Date("2026-03-01T12:00:00.000Z"),
        workspaceId: "ws-1",
        ownerId: "user-1",
      },
    ])
    createManyNotifications.mockResolvedValueOnce([{ id: "n-1", workspaceId: "ws-1", userId: "user-1", createdAt: new Date() }])

    const { GET } = await import("@/app/api/cron/check-stale-leads/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/cron/check-stale-leads"))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.alertedCount).toBe(1)
    expect(createManyNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            dedupeKey: "stale_deal:deal-1:stage-1:2026-03-01T12:00:00.000Z",
          }),
        ],
      })
    )
  })

  it("applies each stage's own maxInactiveDays threshold in the deal query (not the largest)", async () => {
    findStages
      .mockResolvedValueOnce([{ workspaceId: "ws-1" }])
      .mockResolvedValueOnce([
        { id: "stage-fast", name: "Fast", maxInactiveDays: 1 },
        { id: "stage-slow", name: "Slow", maxInactiveDays: 30 },
        { id: "stage-fast-2", name: "Fast 2", maxInactiveDays: 1 },
      ])
    findDeals.mockResolvedValue([])

    const { GET } = await import("@/app/api/cron/check-stale-leads/route")
    const before = Date.now()
    const response = await GET(new NextRequest("http://localhost:3000/api/cron/check-stale-leads"))
    expect(response.status).toBe(200)

    // Har bir chegara guruhi uchun alohida so'rov, workspace bilan cheklangan.
    expect(findDeals).toHaveBeenCalledTimes(2)
    const calls = findDeals.mock.calls.map(([args]) => args.where)
    const fastCall = calls.find((where) => where.stageId.in.includes("stage-fast"))
    const slowCall = calls.find((where) => where.stageId.in.includes("stage-slow"))

    expect(fastCall.workspaceId).toBe("ws-1")
    expect(fastCall.stageId.in).toEqual(["stage-fast", "stage-fast-2"])
    expect(slowCall.stageId.in).toEqual(["stage-slow"])

    const dayMs = 24 * 60 * 60 * 1000
    const fastAgeDays = (before - fastCall.stageChangedAt.lt.getTime()) / dayMs
    const slowAgeDays = (before - slowCall.stageChangedAt.lt.getTime()) / dayMs
    expect(Math.round(fastAgeDays)).toBe(1)
    expect(Math.round(slowAgeDays)).toBe(30)
    expect(createManyNotifications).not.toHaveBeenCalled()
  })

  it("keeps processing other workspaces when one workspace fails", async () => {
    findStages
      .mockResolvedValueOnce([{ workspaceId: "ws-bad" }, { workspaceId: "ws-good" }])
      .mockRejectedValueOnce(new Error("db hiccup"))
      .mockResolvedValueOnce([{ id: "stage-1", name: "S", maxInactiveDays: 2 }])
    findDeals.mockResolvedValueOnce([
      {
        id: "deal-2",
        title: "Deal 2",
        stageId: "stage-1",
        stageChangedAt: new Date("2026-01-01T00:00:00.000Z"),
        workspaceId: "ws-good",
        ownerId: "user-2",
      },
    ])
    createManyNotifications.mockResolvedValueOnce([{ id: "n-1", workspaceId: "ws-1", userId: "user-1", createdAt: new Date() }])

    const { GET } = await import("@/app/api/cron/check-stale-leads/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/cron/check-stale-leads"))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.alertedCount).toBe(1)
    expect(body.failedWorkspaces).toBe(1)
  })
})
