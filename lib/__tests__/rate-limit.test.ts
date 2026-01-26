import { describe, it, expect, vi } from 'vitest'

// Mock redis
vi.mock('../server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    incr: vi.fn(),
    pexpire: vi.fn(),
  }
}))

import { checkRateLimit, apiRateLimiter, authRateLimiter, mediaRateLimiter } from '../server/rate-limit'

describe('Rate Limit Utilities', () => {
  describe('Pre-configured rate limiters', () => {
    it('should have apiRateLimiter', () => {
      expect(apiRateLimiter).toBeDefined()
      expect(typeof apiRateLimiter).toBe('function')
    })

    it('should have authRateLimiter', () => {
      expect(authRateLimiter).toBeDefined()
      expect(typeof authRateLimiter).toBe('function')
    })

    it('should have mediaRateLimiter', () => {
      expect(mediaRateLimiter).toBeDefined()
      expect(typeof mediaRateLimiter).toBe('function')
    })
  })

  describe('checkRateLimit', () => {
    it('should return RateLimitResult', async () => {
      const { redis } = await import('../server/redis')
      vi.mocked(redis.get).mockResolvedValue(null)
      vi.mocked(redis.incr).mockResolvedValue(1)
      vi.mocked(redis.pexpire).mockResolvedValue(1)

      const result = await checkRateLimit('test-key', {
        windowMs: 60000,
        maxRequests: 10,
      })

      expect(result).toHaveProperty('allowed')
      expect(result).toHaveProperty('remaining')
      expect(result).toHaveProperty('resetAt')
      expect(typeof result.allowed).toBe('boolean')
      expect(typeof result.remaining).toBe('number')
      expect(result.resetAt).toBeInstanceOf(Date)
    })
  })
})
