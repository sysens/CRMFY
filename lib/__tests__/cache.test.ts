import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  CACHE_DEFAULT_TTL_SECONDS,
  CACHE_TTL,
  CACHE_KEYS,
  getCached,
  setCache,
  invalidateCache,
  invalidateByPattern,
  invalidateByTag,
  invalidateWorkspaceCache,
  invalidateContactCache,
  invalidateDealCache,
  withCache,
} from '../server/cache'

// Type definitions for mocks
type MockFunction<T = unknown> = {
  (...args: unknown[]): T
  mockResolvedValue: (value: T) => MockFunction<T>
  mockRejectedValue: (value: unknown) => MockFunction<T>
  mockReturnValue: (value: T) => MockFunction<T>
  mockImplementation: (impl: (...args: unknown[]) => T) => MockFunction<T>
  mockResolvedValueOnce: (value: T) => MockFunction<T>
  mockRejectedValueOnce: (value: unknown) => MockFunction<T>
  mock: {
    calls: unknown[][]
  }
}

// Mock redis
vi.mock('../server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    scan: vi.fn(),
    sadd: vi.fn(),
    smembers: vi.fn(),
  },
}))

// Mock logger
vi.mock('../server/logger', () => ({
  logger: {
    error: vi.fn(),
  },
}))

import { redis } from '../server/redis'


// Properly typed mocks
const mockRedisGet = redis.get as unknown as MockFunction<string | null>
const mockRedisSet = redis.set as unknown as MockFunction<string | 'OK' | null>
const mockRedisDel = redis.del as unknown as MockFunction<number>
const mockRedisScan = redis.scan as unknown as MockFunction<[string, string[]]>
const mockRedisSadd = redis.sadd as unknown as MockFunction<number>
const mockRedisSmembers = redis.smembers as unknown as MockFunction<string[]>

describe('Cache', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Constants', () => {
    it('should export correct CACHE_TTL values', () => {
      expect(CACHE_TTL.WORKSPACE).toBe(3600)
      expect(CACHE_TTL.PIPELINES).toBe(1800)
      expect(CACHE_TTL.USER).toBe(3600)
      expect(CACHE_TTL.DASHBOARD).toBe(300)
      expect(CACHE_TTL.CONTACTS).toBe(600)
      expect(CACHE_TTL.DEALS).toBe(600)
    })

    it('should export CACHE_KEYS functions', () => {
      expect(CACHE_KEYS.dashboard('ws-123')).toBe('dashboard:stats:ws-123')
      expect(CACHE_KEYS.pipelines('ws-123')).toBe('pipelines:ws-123')
      expect(CACHE_KEYS.contact('contact-123')).toBe('contact:contact-123')
      expect(CACHE_KEYS.deal('deal-123')).toBe('deal:deal-123')
      expect(CACHE_KEYS.workspace('ws-123')).toBe('workspace:ws-123')
      expect(CACHE_KEYS.user('user-123')).toBe('user:user-123')
    })
  })

  describe('getCached', () => {
    it('should return parsed JSON data when cache hit', async () => {
      const testData = { id: 123, name: 'test' }
      const jsonData = JSON.stringify(testData)

      mockRedisGet.mockResolvedValue(jsonData)

      const result = await getCached<typeof testData>('test-key')

      expect(redis.get).toHaveBeenCalledWith('test-key')
      expect(result).toEqual(testData)
    })

    it('should return null when cache miss', async () => {
      mockRedisGet.mockResolvedValue(null)

      const result = await getCached('test-key')

      expect(result).toBeNull()
    })

    it('should return null when JSON parsing fails', async () => {
      mockRedisGet.mockResolvedValue('invalid json')

      const result = await getCached('test-key')

      expect(result).toBeNull()
    })

    it('should handle Redis errors gracefully', async () => {
      mockRedisGet.mockRejectedValue(new Error('Redis error'))

      const result = await getCached('test-key')

      expect(result).toBeNull()
    })
  })

  describe('setCache', () => {
    it('should set cache with default TTL', async () => {
      const data = { test: 'value' }

      await setCache('test-key', data)

      expect(redis.set).toHaveBeenCalledWith(
        'test-key',
        JSON.stringify(data),
        { ex: CACHE_DEFAULT_TTL_SECONDS }
      )
    })

    it('should set cache with custom TTL', async () => {
      const data = { test: 'value' }

      await setCache('test-key', data, 1800)

      expect(redis.set).toHaveBeenCalledWith(
        'test-key',
        JSON.stringify(data),
        { ex: 1800 }
      )
    })

    it('should set cache with tags', async () => {
      const data = { test: 'value' }
      const tags = ['tag1', 'tag2']

      await setCache('test-key', data, 3600, tags)

      expect(redis.set).toHaveBeenCalledWith(
        'test-key',
        JSON.stringify(data),
        { ex: 3600 }
      )

      expect(redis.sadd).toHaveBeenCalledWith('cache:tags:tag1', 'test-key')
      expect(redis.sadd).toHaveBeenCalledWith('cache:tags:tag2', 'test-key')
    })

    it('should handle Redis errors gracefully', async () => {
      mockRedisSet.mockRejectedValue(new Error('Redis error'))

      // Should not throw
      await expect(setCache('test-key', { test: 'value' })).resolves.not.toThrow()
    })
  })

  describe('invalidateCache', () => {
    it('should delete cache key', async () => {
      await invalidateCache('test-key')

      expect(redis.del).toHaveBeenCalledWith('test-key')
    })

    it('should handle Redis errors gracefully', async () => {
      mockRedisDel.mockRejectedValue(new Error('Redis error'))

      await expect(invalidateCache('test-key')).resolves.not.toThrow()
    })
  })

  describe('invalidateByPattern', () => {
    it('should delete keys matching pattern', async () => {
      const keys = ['key1', 'key2', 'key3']
      mockRedisScan.mockResolvedValue(['0', keys])
      mockRedisDel.mockResolvedValue(3)

      const result = await invalidateByPattern('test:*')

      expect(redis.scan).toHaveBeenCalledWith('0', { match: 'test:*', count: 200 })
      expect(redis.del).toHaveBeenCalledWith(...keys)
      expect(result).toBe(3)
    })

    it('should return 0 when no keys found', async () => {
      mockRedisScan.mockResolvedValue(['0', []])

      const result = await invalidateByPattern('test:*')

      expect(redis.del).not.toHaveBeenCalled()
      expect(result).toBe(0)
    })

    it('should handle Redis errors gracefully', async () => {
      mockRedisScan.mockRejectedValue(new Error('Redis error'))

      const result = await invalidateByPattern('test:*')

      expect(result).toBe(0)
    })
  })

  describe('invalidateByTag', () => {
    it('should delete keys by tag', async () => {
      const keys = ['key1', 'key2']
      mockRedisSmembers.mockResolvedValue(keys)
      mockRedisDel.mockResolvedValueOnce(2).mockResolvedValueOnce(1)

      const result = await invalidateByTag('test-tag')

      expect(redis.smembers).toHaveBeenCalledWith('cache:tags:test-tag')
      expect(redis.del).toHaveBeenNthCalledWith(1, ...keys)
      expect(redis.del).toHaveBeenNthCalledWith(2, 'cache:tags:test-tag')
      expect(result).toBe(2)
    })

    it('should return 0 when no keys found', async () => {
      mockRedisSmembers.mockResolvedValue([])

      const result = await invalidateByTag('test-tag')

      expect(redis.del).not.toHaveBeenCalled()
      expect(result).toBe(0)
    })

    it('should handle Redis errors gracefully', async () => {
      mockRedisSmembers.mockRejectedValue(new Error('Redis error'))

      const result = await invalidateByTag('test-tag')

      expect(result).toBe(0)
    })
  })

  describe('invalidateWorkspaceCache', () => {
    it('should invalidate all workspace-related cache', async () => {
      mockRedisScan
        .mockResolvedValueOnce(['0', ['swr:dashboard:stats:v5:ws-123:1']])
        .mockResolvedValueOnce(['0', ['swr:dashboard:stats:v6:ws-123:1']])
        .mockResolvedValueOnce(['0', ['pipelines:ws-123:1']])

      await invalidateWorkspaceCache('ws-123')

      expect(redis.scan).toHaveBeenCalledWith('0', { match: 'swr:dashboard:stats:v5:ws-123:*', count: 200 })
      expect(redis.scan).toHaveBeenCalledWith('0', { match: 'swr:dashboard:stats:v6:ws-123:*', count: 200 })
      expect(redis.scan).toHaveBeenCalledWith('0', { match: 'pipelines:ws-123:*', count: 200 })
      expect(redis.del).toHaveBeenCalledWith('swr:dashboard:stats:v5:ws-123:1')
      expect(redis.del).toHaveBeenCalledWith('swr:dashboard:stats:v6:ws-123:1')
      expect(redis.del).toHaveBeenCalledWith('pipelines:ws-123:1')
      expect(redis.del).toHaveBeenCalledWith('workspace:ws-123')
    })
  })

  describe('invalidateContactCache', () => {
    it('should invalidate contact cache', async () => {
      await invalidateContactCache('contact-123')

      expect(redis.del).toHaveBeenCalledWith('contact:contact-123')
    })
  })

  describe('invalidateDealCache', () => {
    it('should invalidate deal cache and related data', async () => {
      mockRedisScan
        .mockResolvedValueOnce(['0', ['swr:dashboard:stats:v5:ws-456:1']])
        .mockResolvedValueOnce(['0', ['swr:dashboard:stats:v6:ws-456:1']])

      await invalidateDealCache('deal-123', 'ws-456')

      expect(redis.del).toHaveBeenCalledWith('deal:deal-123')
      expect(redis.scan).toHaveBeenCalledWith('0', { match: 'swr:dashboard:stats:v5:ws-456:*', count: 200 })
      expect(redis.scan).toHaveBeenCalledWith('0', { match: 'swr:dashboard:stats:v6:ws-456:*', count: 200 })
      expect(redis.del).toHaveBeenCalledWith('swr:dashboard:stats:v5:ws-456:1')
      expect(redis.del).toHaveBeenCalledWith('swr:dashboard:stats:v6:ws-456:1')
    })
  })

  describe('withCache', () => {
    it('should return cached data when available', async () => {
      const testData = { id: 123, name: 'test' }
      mockRedisGet.mockResolvedValue(JSON.stringify(testData))

      const result = await withCache('test-key', 3600, async () => ({ id: 456, name: 'fresh' }))

      expect(redis.get).toHaveBeenCalledWith('test-key')
      expect(result).toEqual(testData)
      expect(redis.set).not.toHaveBeenCalled()
    })

    it('should fetch fresh data when cache miss', async () => {
      const freshData = { id: 456, name: 'fresh' }
      mockRedisGet.mockResolvedValue(null)

      const result = await withCache('test-key', 3600, async () => freshData)

      expect(redis.get).toHaveBeenCalledWith('test-key')
      expect(redis.set).toHaveBeenCalledWith('test-key', JSON.stringify(freshData), { ex: 3600 })
      expect(result).toEqual(freshData)
    })

    it('should handle cache errors gracefully', async () => {
      mockRedisGet.mockRejectedValue(new Error('Redis error'))
      const freshData = { id: 456, name: 'fresh' }

      const result = await withCache('test-key', 3600, async () => freshData)

      expect(result).toEqual(freshData)
    })
  })
})
