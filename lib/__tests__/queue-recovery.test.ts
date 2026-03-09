import { beforeEach, describe, expect, it, vi } from "vitest"

const lrange = vi.fn()
const lrem = vi.fn()
const lpush = vi.fn()
const incr = vi.fn()

vi.mock("@/lib/server/redis", () => ({
  redis: {
    lrange,
    lrem,
    lpush,
    incr,
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}))

describe("queue stale processing recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("requeues timed out processing jobs back to pending", async () => {
    const now = Date.now()
    const staleJob = JSON.stringify({
      id: "job-1",
      data: { value: "x" },
      createdAt: now - 120_000,
      attempts: 1,
      maxAttempts: 3,
      status: "processing",
      processingStartedAt: now - 60_000,
    })

    lrange.mockResolvedValue([staleJob])
    lrem.mockResolvedValue(1)
    lpush.mockResolvedValue(1)

    const { requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")

    const recoveredCount = await requeueTimedOutProcessingJobs("email", 30_000)

    expect(recoveredCount).toBe(1)
    expect(lrem).toHaveBeenCalledWith("queue:email:processing", 1, staleJob)
    expect(lpush).toHaveBeenCalledWith(
      "queue:email",
      expect.stringContaining("\"status\":\"pending\"")
    )
  })

  it("ignores fresh processing jobs", async () => {
    const now = Date.now()
    const freshJob = JSON.stringify({
      id: "job-1",
      data: { value: "x" },
      createdAt: now - 10_000,
      attempts: 1,
      maxAttempts: 3,
      status: "processing",
      processingStartedAt: now - 5_000,
    })

    lrange.mockResolvedValue([freshJob])

    const { requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")

    const recoveredCount = await requeueTimedOutProcessingJobs("email", 30_000)

    expect(recoveredCount).toBe(0)
    expect(lrem).not.toHaveBeenCalled()
    expect(lpush).not.toHaveBeenCalled()
  })
})
