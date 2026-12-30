import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockPipeline = {
  get: vi.fn().mockReturnThis(),
  set: vi.fn().mockReturnThis(),
  del: vi.fn().mockReturnThis(),
  sadd: vi.fn().mockReturnThis(),
  srem: vi.fn().mockReturnThis(),
  exec: vi.fn().mockResolvedValue([]),
}

const mockRedisClient = {
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  exists: vi.fn(),
  expire: vi.fn(),
  pexpire: vi.fn(),
  incr: vi.fn(),
  sadd: vi.fn(),
  srem: vi.fn(),
  smembers: vi.fn(),
  mget: vi.fn(),
  scan: vi.fn(),
  zremrangebyscore: vi.fn(),
  zcard: vi.fn(),
  zrange: vi.fn(),
  zrangebyscore: vi.fn(),
  zrevrangebyscore: vi.fn(),
  zadd: vi.fn(),
  zrem: vi.fn(),
  publish: vi.fn(),
  lpush: vi.fn(),
  ltrim: vi.fn(),
  lrange: vi.fn(),
  rpop: vi.fn(),
  lrem: vi.fn(),
  llen: vi.fn(),
  hget: vi.fn(),
  keys: vi.fn(),
  eval: vi.fn(),
  ping: vi.fn(),
  on: vi.fn(),
  pipeline: vi.fn(() => mockPipeline),
}

vi.mock("ioredis", () => ({
  Redis: vi.fn(function () { return mockRedisClient }),
}))

vi.mock("../server/logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

import {
  deleteWithCache,
  getWithCache,
  invalidateLocalCache,
  redis,
  setWithCache,
  withRedisOperationTimeout,
} from "../server/redis"

describe("Redis Utils", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.REDIS_URL = "redis://localhost:6379"
  })

  afterEach(() => {
    invalidateLocalCache()
    delete process.env.REDIS_URL
  })

  describe("redis proxy", () => {
    it("throws when REDIS_URL is missing", async () => {
      delete process.env.REDIS_URL
      expect(() => redis.get("test")).toThrow("Redis configuration missing: REDIS_URL required")
    })

    it("creates client when REDIS_URL is provided", async () => {
      mockRedisClient.get.mockResolvedValueOnce(null)
      await expect(redis.get("test")).resolves.toBeNull()
    })
  })

  describe("getWithCache", () => {
    it("returns null when Redis value is not found", async () => {
      mockRedisClient.get.mockResolvedValueOnce(null)
      const result = await getWithCache<string>("test-key")
      expect(result).toBeNull()
    })

    it("uses local cache on repeated read", async () => {
      mockRedisClient.get.mockResolvedValueOnce("test-value")
      const first = await getWithCache<string>("test-key")
      const second = await getWithCache<string>("test-key")

      expect(first).toBe("test-value")
      expect(second).toBe("test-value")
      expect(mockRedisClient.get).toHaveBeenCalledTimes(1)
    })

    it("respects skipLocal option", async () => {
      mockRedisClient.get.mockResolvedValue("remote-value")
      await setWithCache("test-key", "local-value", { localTtl: 1000 })
      const result = await getWithCache<string>("test-key", { skipLocal: true })
      expect(result).toBe("remote-value")
    })

    it("reads cached lists from Redis every time, because other processes clear them there", async () => {
      await setWithCache("qc:contacts:ws-1:list", { data: ["old"] }, { ex: 30 })
      mockRedisClient.get.mockResolvedValueOnce(null)

      await expect(getWithCache("qc:contacts:ws-1:list")).resolves.toBeNull()
    })

    it("never uses local cache for auth-sensitive session keys", async () => {
      mockRedisClient.get.mockResolvedValue("remote-session")

      await setWithCache("session:test-session", "cached-session", { localTtl: 1000 })

      const first = await getWithCache<string>("session:test-session")
      const second = await getWithCache<string>("session:test-session")

      expect(first).toBe("remote-session")
      expect(second).toBe("remote-session")
      expect(mockRedisClient.get).toHaveBeenCalledTimes(2)
    })
  })

  describe("setWithCache", () => {
    it("stores value with optional expiry", async () => {
      mockRedisClient.set.mockResolvedValue("OK")
      await expect(setWithCache("test-key", "value", { ex: 300 })).resolves.not.toThrow()
      expect(mockRedisClient.set).toHaveBeenCalled()
    })
  })

  describe("deleteWithCache", () => {
    it("deletes key from redis and local cache", async () => {
      mockRedisClient.del.mockResolvedValue(1)
      await expect(deleteWithCache("test-key")).resolves.not.toThrow()
      expect(mockRedisClient.del).toHaveBeenCalledWith("test-key")
    })
  })

  describe("withRedisOperationTimeout", () => {
    it("fails fast when redis command does not resolve", async () => {
      await expect(
        withRedisOperationTimeout(new Promise(() => undefined), "redis_test_timeout", 10)
      ).rejects.toThrow("redis_test_timeout")
    })
  })
})
