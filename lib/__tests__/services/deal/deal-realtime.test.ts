import { describe, expect, it, vi } from "vitest"

const { broadcastRealtime } = vi.hoisted(() => ({ broadcastRealtime: vi.fn(async () => {}) }))

vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime }))
vi.mock("@/lib/server/services/deal/deal.repository", () => ({}))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/audit-logger", () => ({ AuditAction: {}, createAuditLog: vi.fn() }))
vi.mock("@/lib/server/services/org-structure", () => ({ orgStructureService: {} }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/cache", () => ({ cache: { del: vi.fn() }, invalidateDealCache: vi.fn() }))
vi.mock("@/lib/server/db/cache", () => ({
  cachedQuery: vi.fn(),
  getCacheKey: vi.fn(),
  CACHE_STRATEGIES: {},
  invalidateEntityCache: vi.fn(),
}))

import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"

describe("invalidateDealCaches", () => {
  it("ommaviy amalda ham ochiq doskalarga mijoz tinglaydigan bitta xabar yuboradi", async () => {
    await invalidateDealCaches("ws-1", ["d-1", "d-2", "d-3"], ["p-1"])

    expect(broadcastRealtime).toHaveBeenCalledOnce()
    expect(broadcastRealtime).toHaveBeenCalledWith("ws-1", {
      type: "deal.updated",
      payload: { dealId: "d-1", sourceTs: expect.any(Number) },
    })
  })
})
