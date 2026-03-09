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
      createMany: createManyNotifications,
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
    findStages.mockResolvedValueOnce([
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
    createManyNotifications.mockResolvedValueOnce({ count: 1 })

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
})
