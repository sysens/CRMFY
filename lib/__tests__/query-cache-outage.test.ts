import { beforeEach, describe, expect, it, vi } from "vitest"

const redisMocks = vi.hoisted(() => ({
  sadd: vi.fn(),
  smembers: vi.fn(),
  setWithCache: vi.fn(),
}))

vi.mock("@/lib/server/redis", () => ({
  redis: { sadd: redisMocks.sadd, smembers: redisMocks.smembers },
  getWithCache: vi.fn().mockResolvedValue(null),
  setWithCache: redisMocks.setWithCache,
  deleteWithCache: vi.fn(),
}))
vi.mock("@/lib/server/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }))

import { cachedQuery, invalidateEntityCache } from "@/lib/server/db/cache"

describe("query cache while Redis is down", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    redisMocks.sadd.mockRejectedValue(new Error("Connection is closed."))
    redisMocks.smembers.mockRejectedValue(new Error("Connection is closed."))
  })

  it("returns the database result and stores nothing it could not invalidate later", async () => {
    const query = vi.fn().mockResolvedValue([{ id: "contact-1" }])

    await expect(cachedQuery("contacts:ws-1", query, { tags: ["contacts:ws-1"] })).resolves.toEqual([
      { id: "contact-1" },
    ])
    expect(query).toHaveBeenCalledTimes(1)
    expect(redisMocks.setWithCache).not.toHaveBeenCalled()
  })

  it("still reports an error of the query itself", async () => {
    await expect(
      cachedQuery("contacts:ws-1", () => Promise.reject(new Error("db down")), { tags: ["contacts:ws-1"] })
    ).rejects.toThrow("db down")
  })

  it("does not fail a saved change", async () => {
    await expect(invalidateEntityCache("contacts", "ws-1")).resolves.toBeUndefined()
  })
})
