import { describe, expect, it, vi } from "vitest"

import { maybeDeserialize } from "@/lib/server/redis/serialization"

const store = vi.hoisted(() => new Map<string, string>())

// Haqiqiy adapter kabi: o'qishda JSON'ni o'zi obyektga aylantiradi
vi.mock("@/lib/server/redis", () => ({
  redis: {
    setex: async (key: string, _ttl: number, value: string) => store.set(key, value),
    get: async (key: string) => (store.has(key) ? maybeDeserialize(store.get(key)!) : null),
  },
}))

import { MultiLevelCache } from "@/lib/server/multi-level-cache"

describe("MultiLevelCache", () => {
  it("reads a value that another process saved in Redis", async () => {
    await new MultiLevelCache<{ id: string }>("test").set("chat-1", { id: "42" })
    const otherProcess = new MultiLevelCache<{ id: string }>("test")

    expect(await otherProcess.get("chat-1")).toEqual({ id: "42" })
    expect(otherProcess.getStats()).toMatchObject({ l2Hits: 1, misses: 0 })
  })
})
