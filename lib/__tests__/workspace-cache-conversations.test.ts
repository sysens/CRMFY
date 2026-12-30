import { beforeEach, describe, expect, it, vi } from "vitest"

const { redisGet, redisSet, redisSadd, redisExpire, redisPing, conversationFindMany } = vi.hoisted(() => ({
  redisGet: vi.fn(),
  redisSet: vi.fn(),
  redisSadd: vi.fn(),
  redisExpire: vi.fn(),
  redisPing: vi.fn(),
  conversationFindMany: vi.fn(),
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    get: redisGet,
    set: redisSet,
    sadd: redisSadd,
    expire: redisExpire,
    ping: redisPing,
    smembers: vi.fn(async () => []),
    del: vi.fn(),
    pipeline: vi.fn(),
  },
  withRedisOperationTimeout: <T,>(operation: Promise<T>) => operation,
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: {
      findMany: conversationFindMany,
      count: vi.fn(async () => 0),
    },
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

function cacheKeyOfLastGet(): string {
  return redisGet.mock.calls[redisGet.mock.calls.length - 1]?.[0] as string
}

describe("workspace conversation cache keys", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    redisGet.mockResolvedValue(null)
    redisSet.mockResolvedValue("OK")
    redisSadd.mockResolvedValue(1)
    redisExpire.mockResolvedValue(1)
    conversationFindMany.mockResolvedValue([])
  })

  it("never shares a list cache key between admin, restricted operators and pages", async () => {
    const { getCachedConversations } = await import("@/lib/server/cache/workspace-cache")

    await getCachedConversations("ws-1", { includeArchived: false })
    const adminKey = cacheKeyOfLastGet()

    await getCachedConversations("ws-1", {
      includeArchived: false,
      restrictToCurrentUser: true,
      userId: "operator-1",
      inboxRoutingMode: "per_user",
    })
    const operatorKey = cacheKeyOfLastGet()

    await getCachedConversations("ws-1", {
      includeArchived: false,
      restrictToCurrentUser: true,
      userId: "operator-2",
      inboxRoutingMode: "per_user",
    })
    const otherOperatorKey = cacheKeyOfLastGet()

    await getCachedConversations("ws-1", { includeArchived: false }, "cursor-2")
    const secondPageKey = cacheKeyOfLastGet()

    await getCachedConversations("ws-1", { includeArchived: true })
    const archivedKey = cacheKeyOfLastGet()

    await getCachedConversations("ws-1", { includeArchived: false, blockedOnly: true })
    const blockedKey = cacheKeyOfLastGet()

    await getCachedConversations("ws-1", { includeArchived: false, q: "ali" })
    const searchKey = cacheKeyOfLastGet()

    const keys = [
      adminKey,
      operatorKey,
      otherOperatorKey,
      secondPageKey,
      archivedKey,
      blockedKey,
      searchKey,
    ]
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) {
      expect(key).toMatch(/^cache:conversations:ws-1:list:[0-9a-f]{64}$/)
    }
  })

  it("does not ping Redis before cache operations and expires tag sets", async () => {
    const { getCachedConversations } = await import("@/lib/server/cache/workspace-cache")

    await getCachedConversations("ws-1", { includeArchived: false })

    expect(redisPing).not.toHaveBeenCalled()
    expect(redisSadd).toHaveBeenCalledWith("cache:keys:conversations:ws-1", expect.stringMatching(/^cache:conversations:ws-1:list:/))
    expect(redisExpire).toHaveBeenCalledWith("cache:keys:conversations:ws-1", expect.any(Number))
  })

  it("filters the page by blocked state and search text", async () => {
    const { getCachedConversations } = await import("@/lib/server/cache/workspace-cache")

    await getCachedConversations("ws-1", { includeArchived: false, blockedOnly: true, q: "@ali" })

    const where = conversationFindMany.mock.calls[0]?.[0].where
    expect(where.blockedAt).toEqual({ not: null })
    expect(where).not.toHaveProperty("archivedAt")
    expect(JSON.stringify(where.AND)).toContain('"username":{"contains":"ali","mode":"insensitive"}')
  })

  it.each([
    [false, null],
    [true, { not: null }],
  ])("shows archived chats only in the archive (archive open: %s)", async (includeArchived, archivedAt) => {
    const { getCachedConversations } = await import("@/lib/server/cache/workspace-cache")

    await getCachedConversations("ws-1", { includeArchived })

    expect(conversationFindMany.mock.calls[0]?.[0].where.archivedAt).toEqual(archivedAt)
  })

  it("excludes deleted messages from the last-message preview", async () => {
    const { getCachedConversations } = await import("@/lib/server/cache/workspace-cache")

    await getCachedConversations("ws-1", { includeArchived: false })

    expect(conversationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          messages: expect.objectContaining({ where: { deletedAt: null }, take: 1 }),
        }),
      })
    )
  })
})
