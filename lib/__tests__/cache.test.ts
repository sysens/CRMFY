import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
  }
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  }
}))

import { getCached, setCache, invalidateCache, withCache } from '@/lib/server/cache'
import { redis } from '@/lib/server/redis'

describe('Cache Functions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getCached', () => {
    it('should return parsed data when cache hit', async () => {
      const mockData = { id: '1', name: 'Test' }
      vi.mocked(redis.get).mockResolvedValue(JSON.stringify(mockData))

      const result = await getCached<typeof mockData>('test-key')
      
      expect(result).toEqual(mockData)
      expect(redis.get).toHaveBeenCalledWith('test-key')
    })

    it('should return null when cache miss', async () => {
      vi.mocked(redis.get).mockResolvedValue(null)

      const result = await getCached('test-key')
      
      expect(result).toBeNull()
    })

    it('should return null on error', async () => {
      vi.mocked(redis.get).mockRejectedValue(new Error('Redis error'))

      const result = await getCached('test-key')
      
      expect(result).toBeNull()
    })
  })

  describe('setCache', () => {
    it('should set cache with TTL', async () => {
      const data = { id: '1' }
      vi.mocked(redis.set).mockResolvedValue('OK')

      await setCache('test-key', data, 3600)
      
      expect(redis.set).toHaveBeenCalledWith(
        'test-key',
        JSON.stringify(data),
        { ex: 3600 }
      )
    })
  })

  describe('invalidateCache', () => {
    it('should delete cache key', async () => {
      vi.mocked(redis.del).mockResolvedValue(1)

      await invalidateCache('test-key')
      
      expect(redis.del).toHaveBeenCalledWith('test-key')
    })
  })

  describe('withCache', () => {
    it('should return cached data if available', async () => {
      const cachedData = { id: '1', cached: true }
      vi.mocked(redis.get).mockResolvedValue(JSON.stringify(cachedData))
      const queryFn = vi.fn()

      const result = await withCache('test-key', 3600, queryFn)
      
      expect(result).toEqual(cachedData)
      expect(queryFn).not.toHaveBeenCalled()
    })

    it('should call query and cache result on miss', async () => {
      const freshData = { id: '2', fresh: true }
      vi.mocked(redis.get).mockResolvedValue(null)
      vi.mocked(redis.set).mockResolvedValue('OK')
      const queryFn = vi.fn().mockResolvedValue(freshData)

      const result = await withCache('test-key', 3600, queryFn)
      
      expect(result).toEqual(freshData)
      expect(queryFn).toHaveBeenCalled()
      expect(redis.set).toHaveBeenCalled()
    })
  })
})
