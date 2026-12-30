import { beforeEach, describe, expect, it, vi } from "vitest"

const redisGet = vi.hoisted(() => vi.fn())
vi.hoisted(() => {
  process.env.REDIS_URL = "redis://127.0.0.1:6379"
})
vi.mock("ioredis", () => ({
  Redis: class {
    status = "ready"
    on = vi.fn()
    removeListener = vi.fn()
    subscribe = vi.fn()
    unsubscribe = vi.fn(async () => {})
    quit = vi.fn(async () => {})
  },
}))
vi.mock("@/lib/server/redis", () => ({ redis: { get: redisGet, del: vi.fn() } }))
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const answer = { success: true, url: "https://cdn.crmfy.test/file" }

describe("waitForMediaResponse", () => {
  beforeEach(() => vi.clearAllMocks())

  // The redis wrapper turns stored JSON into an object by itself.
  it.each([
    { name: "an object", stored: [answer] },
    { name: "a JSON string", stored: [JSON.stringify(answer)] },
    { name: "an object that is stored a little later", stored: [null, answer] },
  ])("reads $name", async ({ stored }) => {
    for (const value of stored) redisGet.mockResolvedValueOnce(value)
    const { waitForMediaResponse } = await import("@/lib/server/telegram-media-handler")

    await expect(waitForMediaResponse("r-1", 3_000)).resolves.toEqual(answer)
  })
})
