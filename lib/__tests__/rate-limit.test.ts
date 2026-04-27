import { afterEach, describe, expect, it, vi } from 'vitest'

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

import { checkApiRateLimit, checkRateLimit, apiRateLimiter, authRateLimiter, getIP, mediaRateLimiter } from '../server/rate-limit'

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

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

    it('should fail closed in production when redis is unavailable', async () => {
      const { redis } = await import('../server/redis')
      vi.stubEnv('NODE_ENV', 'production')
      vi.mocked(redis.get).mockRejectedValue(new Error('redis unavailable'))

      const result = await checkRateLimit('production-key', {
        windowMs: 60000,
        maxRequests: 10,
      })

      expect(result.allowed).toBe(false)
      expect(result.remaining).toBe(0)
      expect(result.retryAfter).toBeGreaterThan(0)
    })

    it('should not allow production memory fallback unless explicitly enabled', async () => {
      const { redis } = await import('../server/redis')
      vi.stubEnv('NODE_ENV', 'production')
      vi.mocked(redis.get).mockRejectedValue(new Error('redis unavailable'))

      const result = await checkRateLimit('production-memory-fallback-key', {
        windowMs: 60000,
        maxRequests: 10,
        onError: 'memory-fallback',
      })

      expect(result.allowed).toBe(false)
      expect(result.remaining).toBe(0)
      expect(result.retryAfter).toBeGreaterThan(0)
    })

    it('should use bounded memory fallback for non-default API limits in production', async () => {
      const { redis } = await import('../server/redis')
      vi.stubEnv('NODE_ENV', 'production')
      vi.mocked(redis.get).mockRejectedValue(new Error('redis unavailable'))

      const result = await checkApiRateLimit('api:default:sid:test-session', 120, 60)

      expect(result.allowed).toBe(true)
      expect(result.remaining).toBe(119)
      expect(result.retryAfter).toBeUndefined()
    })
  })

  describe('getIP', () => {
    it('should not trust forwarded headers in development by default', () => {
      vi.stubEnv('NODE_ENV', 'development')

      const ip = getIP({
        headers: {
          'x-forwarded-for': '198.51.100.10',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('10.0.0.1')
    })

    it('should prefer trusted forwarded headers in production', () => {
      vi.stubEnv('NODE_ENV', 'production')

      const ip = getIP({
        headers: {
          'cf-ray': 'test-ray',
          'x-forwarded-for': '198.51.100.10, 10.0.0.1',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should fall back to remote address when proxy headers are not trusted', () => {
      vi.stubEnv('NODE_ENV', 'production')

      const ip = getIP({
        headers: {
          'x-forwarded-for': '198.51.100.10',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('10.0.0.1')
    })

    it('should trust forwarded headers when explicitly configured', () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUST_PROXY_HEADERS', 'true')

      const ip = getIP({
        headers: {
          'x-forwarded-for': '198.51.100.10, 10.0.0.1',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should trust generic reverse proxy headers in production auto mode', () => {
      vi.stubEnv('NODE_ENV', 'production')

      const ip = getIP({
        headers: {
          'x-forwarded-for': '198.51.100.10, 10.0.0.1',
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'crmfy.uz',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should parse RFC7239 forwarded header in production auto mode', () => {
      vi.stubEnv('NODE_ENV', 'production')

      const ip = getIP({
        headers: {
          forwarded: 'for=198.51.100.10;proto=https;host=crmfy.uz',
          via: '1.1 dokploy',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should ignore spoofed forwarded headers when the direct remote address is public', () => {
      vi.stubEnv('NODE_ENV', 'production')

      const ip = getIP({
        headers: {
          'x-forwarded-for': '198.51.100.10',
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'crmfy.uz',
        },
        socket: {
          remoteAddress: '203.0.113.10',
        },
      })

      expect(ip).toBe('203.0.113.10')
    })
  })
})
