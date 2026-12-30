import { beforeEach, describe, expect, it, vi } from "vitest"

const redisGet = vi.fn()
const redisSet = vi.fn()

vi.mock("@/lib/server/redis", () => ({
  redis: { get: redisGet, set: redisSet, del: vi.fn() },
}))

const input = { kind: "calls", workspaceId: "ws-1", scopeKey: "all", params: [] }

function cacheEntry(ageSeconds: number) {
  const timestamp = Date.now() - ageSeconds * 1000
  return JSON.stringify({ data: "old", timestamp, staleAt: timestamp + 60_000 })
}

describe("analytics cache", () => {
  let cached: string

  beforeEach(() => {
    vi.clearAllMocks()
    redisSet.mockResolvedValue("OK")
    redisGet.mockImplementation(async (key: string) => (key.startsWith("swr:") ? cached : null))
  })

  it("recalculates on the first refresh instead of returning numbers older than a minute", async () => {
    const { withAnalyticsCache } = await import("@/lib/server/services/analytics/analytics-cache")
    const query = vi.fn(async () => "new")

    cached = cacheEntry(30)
    expect(await withAnalyticsCache(input, query)).toBe("old")
    expect(query).not.toHaveBeenCalled()

    cached = cacheEntry(8 * 60)
    expect(await withAnalyticsCache(input, query)).toBe("new")
  })
})
