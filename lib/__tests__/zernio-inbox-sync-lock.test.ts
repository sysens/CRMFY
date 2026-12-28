import { beforeEach, describe, expect, it, vi } from "vitest"

const { store, redisState, redisMock } = vi.hoisted(() => {
  const store = new Map<string, string>()
  const redisState = { failing: false }
  const redisMock = {
    set: async (key: string, value: string, options?: { nx?: boolean }) => {
      if (redisState.failing) throw new Error("redis down")
      if (options?.nx && store.has(key)) return null
      store.set(key, String(value))
      return "OK"
    },
    get: async (key: string) => {
      if (redisState.failing) throw new Error("redis down")
      return store.get(key) ?? null
    },
    del: async (...keys: string[]) => {
      if (redisState.failing) throw new Error("redis down")
      let removed = 0
      for (const key of keys) {
        if (store.delete(key)) removed += 1
      }
      return removed
    },
    eval: async (script: string, keys: string[], args: string[]) => {
      if (redisState.failing) throw new Error("redis down")
      const [key] = keys
      if (store.get(key) !== args[0]) return 0
      if (script.includes("'del'")) {
        store.delete(key)
      }
      return 1
    },
  }
  return { store, redisState, redisMock }
})

vi.mock("@/lib/server/redis", () => ({ redis: redisMock }))

const findMany = vi.fn()
const findFirst = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findMany: (...args: unknown[]) => findMany(...args),
      findFirst: (...args: unknown[]) => findFirst(...args),
    },
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({
  ensureLeadForConversation: vi.fn(async () => {}),
}))
// Ushbu testlarda haqiqiy Zernio sync ishlamasligi uchun config `null` qaytaradi.
vi.mock("@/lib/server/zernio-inbox-config", () => ({
  getZernioChannelConfig: vi.fn(() => null),
  readZernioCredentials: vi.fn(() => ({})),
}))

import {
  runWithZernioAccountSyncLock,
  syncConnectedZernioInboxes,
} from "@/lib/server/zernio-inbox-sync"

const LOCK_KEY = "zernio:inbox-sync:lock:ca-1"
const DIRTY_KEY = "zernio:inbox-sync:dirty:ca-1"
const CURSOR_KEY = "zernio:inbox-sync:cursor"

describe("runWithZernioAccountSyncLock", () => {
  beforeEach(() => {
    store.clear()
    redisState.failing = false
    vi.clearAllMocks()
  })

  it("runs under the lock and releases it afterwards", async () => {
    const run = vi.fn(async () => {
      expect(store.has(LOCK_KEY)).toBe(true)
    })

    await expect(runWithZernioAccountSyncLock("ca-1", { markDirtyIfBusy: true }, run)).resolves.toBe("ran")
    expect(run).toHaveBeenCalledTimes(1)
    expect(store.has(LOCK_KEY)).toBe(false)
  })

  it("skips and marks dirty when another sync holds the lock", async () => {
    store.set(LOCK_KEY, "other-token")
    const run = vi.fn(async () => {})

    await expect(runWithZernioAccountSyncLock("ca-1", { markDirtyIfBusy: true }, run)).resolves.toBe("skipped")
    expect(run).not.toHaveBeenCalled()
    expect(store.get(DIRTY_KEY)).toBe("1")
    // Begona lock'ga tegilmaydi
    expect(store.get(LOCK_KEY)).toBe("other-token")
  })

  it("cron-style callers skip without marking dirty", async () => {
    store.set(LOCK_KEY, "other-token")
    const run = vi.fn(async () => {})

    await expect(runWithZernioAccountSyncLock("ca-1", { markDirtyIfBusy: false }, run)).resolves.toBe("skipped")
    expect(store.has(DIRTY_KEY)).toBe(false)
  })

  it("re-runs once when a webhook marked the account dirty during the sync", async () => {
    let calls = 0
    const run = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        // Concurrent webhook arrives while we hold the lock
        await runWithZernioAccountSyncLock("ca-1", { markDirtyIfBusy: true }, async () => {
          throw new Error("must not run concurrently")
        })
      }
    })

    await expect(runWithZernioAccountSyncLock("ca-1", { markDirtyIfBusy: true }, run)).resolves.toBe("ran")
    expect(run).toHaveBeenCalledTimes(2)
    expect(store.has(DIRTY_KEY)).toBe(false)
    expect(store.has(LOCK_KEY)).toBe(false)
  })

  it("falls back to running without a lock when redis is unavailable", async () => {
    redisState.failing = true
    const run = vi.fn(async () => {})

    await expect(runWithZernioAccountSyncLock("ca-1", { markDirtyIfBusy: true }, run)).resolves.toBe("ran")
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe("syncConnectedZernioInboxes round-robin cursor", () => {
  beforeEach(() => {
    store.clear()
    redisState.failing = false
    vi.clearAllMocks()
    findMany.mockReset()
    findFirst.mockReset()
  })

  const account = (id: string) => ({
    id,
    workspaceId: "ws-1",
    userId: null,
    provider: "instagram",
    externalId: id,
    accessTokenEncrypted: "key",
    credentials: { zernioApiKey: true },
  })

  it("starts from the beginning without a cursor and stores the last attempted id", async () => {
    findMany.mockResolvedValueOnce([account("a"), account("b")])

    await syncConnectedZernioInboxes({ limitAccounts: 2 })

    expect(findMany).toHaveBeenCalledTimes(1)
    const query = findMany.mock.calls[0][0]
    expect(query.orderBy).toEqual({ id: "asc" })
    expect(query.take).toBe(2)
    expect(query.where.status).toEqual({ in: ["connected", "active"] })
    expect(store.get(CURSOR_KEY)).toBe("b")
  })

  it("resumes after the cursor and wraps around to the start", async () => {
    store.set(CURSOR_KEY, "b")
    findMany
      .mockResolvedValueOnce([account("c")]) // id > "b"
      .mockResolvedValueOnce([account("a")]) // wrap: id <= "b"

    await syncConnectedZernioInboxes({ limitAccounts: 2 })

    expect(findMany).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(findMany.mock.calls[0][0].where)).toContain('"gt":"b"')
    expect(JSON.stringify(findMany.mock.calls[1][0].where)).toContain('"lte":"b"')
    expect(findMany.mock.calls[1][0].take).toBe(1)
    expect(store.get(CURSOR_KEY)).toBe("a")
  })

  it("tolerates redis failure by starting from the beginning", async () => {
    redisState.failing = true
    findMany.mockResolvedValueOnce([account("a")])

    await expect(syncConnectedZernioInboxes({ limitAccounts: 20 })).resolves.toMatchObject({
      errors: [],
    })
    expect(findMany).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(findMany.mock.calls[0][0].where)).not.toContain('"gt"')
  })

  it("does not touch the cursor for single-account (webhook) syncs", async () => {
    findFirst.mockResolvedValueOnce(account("x"))

    await syncConnectedZernioInboxes({ channelAccountId: "x", workspaceId: "ws-1", limitAccounts: 1 })

    expect(findMany).not.toHaveBeenCalled()
    expect(store.has(CURSOR_KEY)).toBe(false)
  })
})
