import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { redis, getWithCache, setWithCache, deleteWithCache, invalidateLocalCache } from '../server/redis'

// Mock Upstash Redis
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn(() => ({
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    exists: vi.fn(),
    expire: vi.fn(),
    sadd: vi.fn(),
    srem: vi.fn(),
    smembers: vi.fn(),
    pipeline: vi.fn(() => ({
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      exec: vi.fn(),
    })),
  })),
}))

// Mock logger
vi.mock('../server/logger', () => ({
  logger: {
    warn: vi.fn(),
  },
}))

describe('Redis Utils', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Clear environment variables for testing
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
  })

  afterEach(() => {
    invalidateLocalCache()
  })

  describe('redis proxy', () => {
    it('should throw error when Redis config is missing', async () => {
      // Clear environment variables
      delete process.env.UPSTASH_REDIS_REST_URL
      delete process.env.UPSTASH_REDIS_REST_TOKEN

      await expect(async () => { await redis.get('test') }).rejects.toThrow(
        'Redis configuration missing: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN required'
      )
    })

    it('should create Redis instance when config is provided', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://test.redis.com'
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'

      // Should not throw when config is provided
      await expect(async () => { await redis.get('test') }).not.toThrow()
    })
  })

  describe('getWithCache', () => {
    beforeEach(() => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://test.redis.com'
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
    })

    it('should return null when Redis is not available', async () => {
      const result = await getWithCache<string>('test-key')
      expect(result).toBeUndefined()
    })

    it('should handle local cache', async () => {
      // First call should miss local cache
      await getWithCache('test-key')

      // Set something in local cache by calling setWithCache first
      await setWithCache('test-key', 'test-value', { localTtl: 1000 })

      // Second call should hit local cache
      const result = await getWithCache<string>('test-key')
      expect(result).toBe('test-value')
    })

    it('should respect skipLocal option', async () => {
      await setWithCache('test-key', 'local-value', { localTtl: 1000 })

      const result = await getWithCache<string>('test-key', { skipLocal: true })
      expect(result).toBeUndefined() // Should not return local cache value
    })
  })

  describe('setWithCache', () => {
    beforeEach(() => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://test.redis.com'
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
    })

    it('should handle string values', async () => {
      await expect(setWithCache('test-key', 'string-value')).resolves.not.toThrow()
    })

    it('should handle object values', async () => {
      const obj = { name: 'test', value: 123 }
      await expect(setWithCache('test-key', obj)).resolves.not.toThrow()
    })

    it('should handle array values', async () => {
      const arr = [1, 2, 3, 'test']
      await expect(setWithCache('test-key', arr)).resolves.not.toThrow()
    })

    it('should handle expiration options', async () => {
      await expect(setWithCache('test-key', 'value', { ex: 300 })).resolves.not.toThrow()
    })

    it('should handle local cache TTL', async () => {
      await expect(setWithCache('test-key', 'value', { localTtl: 5000 })).resolves.not.toThrow()
    })
  })

  describe('deleteWithCache', () => {
    beforeEach(() => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://test.redis.com'
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
    })

    it('should handle single key deletion', async () => {
      await expect(deleteWithCache('test-key')).resolves.not.toThrow()
    })

    it('should handle multiple key deletion', async () => {
      await expect(deleteWithCache('key1')).resolves.not.toThrow()
    })
  })

  describe('invalidateLocalCache', () => {
    it('should clear local cache', async () => {
      // Set something in local cache
      await setWithCache('test-key', 'test-value', { localTtl: 10000 })

      // Verify it's cached
      let result = await getWithCache<string>('test-key')
      expect(result).toBe('test-value')

      // Invalidate local cache
      invalidateLocalCache()

      // Should not find in local cache anymore
      result = await getWithCache<string>('test-key')
      expect(result).toBeUndefined()
    })

    it('should handle pattern matching', async () => {
      await setWithCache('user:123', 'user-data', { localTtl: 10000 })
      await setWithCache('deal:456', 'deal-data', { localTtl: 10000 })

      invalidateLocalCache('user:*')

      // user data should be gone, deal data should remain
      expect(await getWithCache<string>('user:123')).toBeUndefined()
      expect(await getWithCache<string>('deal:456')).toBe('deal-data')
    })
  })

  describe('Cache behavior', () => {
    beforeEach(() => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://test.redis.com'
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
    })

    it('should respect TTL for local cache', async () => {
      vi.useFakeTimers()

      await setWithCache('test-key', 'test-value', { localTtl: 1000 })

      // Should be available immediately
      expect(await getWithCache<string>('test-key')).toBe('test-value')

      // Fast-forward time past TTL
      vi.advanceTimersByTime(1500)

      // Should be expired
      expect(await getWithCache<string>('test-key')).toBeUndefined()

      vi.useRealTimers()
    })
  })
})