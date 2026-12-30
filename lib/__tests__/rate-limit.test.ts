import { afterEach, describe, expect, it, vi } from 'vitest'

// Mock redis
vi.mock('../server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    incr: vi.fn(),
    pexpire: vi.fn(),
    pttl: vi.fn(),
  }
}))

import { checkApiRateLimit, checkRateLimit, apiRateLimiter, authRateLimiter, getIP, mediaRateLimiter, peekRateLimit, resetRateLimit } from '../server/rate-limit'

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

  describe('peekRateLimit / resetRateLimit', () => {
    it('reports exhaustion without incrementing the counter', async () => {
      const { redis } = await import('../server/redis')
      vi.mocked(redis.get).mockResolvedValue('10')
      vi.mocked(redis.pttl).mockResolvedValue(125_400)

      const result = await peekRateLimit('acct:hash', {
        windowMs: 15 * 60 * 1000,
        maxRequests: 10,
        keyPrefix: 'ratelimit:login:account',
      })

      expect(result.allowed).toBe(false)
      // Kutish vaqti kalitning haqiqiy TTL'idan olinadi.
      expect(result.retryAfter).toBe(126)
      expect(redis.incr).not.toHaveBeenCalled()
    })

    it('restores the expiry of a blocked key that lost its TTL', async () => {
      const { redis } = await import('../server/redis')
      vi.mocked(redis.get).mockResolvedValue('10')
      vi.mocked(redis.pttl).mockResolvedValue(-1)

      const result = await checkRateLimit('acct:stuck', { windowMs: 60000, maxRequests: 10 })

      expect(result).toMatchObject({ allowed: false, retryAfter: 60 })
      expect(redis.pexpire).toHaveBeenCalledWith(expect.stringContaining('acct:stuck'), 60000)
    })

    it('allows when below the threshold', async () => {
      const { redis } = await import('../server/redis')
      vi.mocked(redis.get).mockResolvedValue('3')

      const result = await peekRateLimit('acct:hash', {
        windowMs: 60000,
        maxRequests: 10,
        keyPrefix: 'ratelimit:login:account',
      })

      expect(result.allowed).toBe(true)
      expect(result.remaining).toBe(7)
      expect(redis.incr).not.toHaveBeenCalled()
    })

    it('deletes the counter key on reset', async () => {
      const { redis } = await import('../server/redis')
      vi.mocked(redis.del).mockResolvedValue(1)

      await resetRateLimit('acct:hash', 'ratelimit:login:account')

      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('ratelimit:login:account'))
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

    it('should not trust proxy headers just because a client-supplied cf-ray header exists', () => {
      vi.stubEnv('NODE_ENV', 'production')

      const ip = getIP({
        headers: {
          'cf-ray': 'test-ray',
          'cf-connecting-ip': '203.0.113.99',
          'x-forwarded-for': '198.51.100.10, 10.0.0.1',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('10.0.0.1')
    })

    it('should ignore spoofable Forwarded, CF-Connecting-IP and X-Real-IP headers by default', () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUST_PROXY_HEADERS', 'true')

      const ip = getIP({
        headers: {
          forwarded: 'for=203.0.113.1',
          'cf-connecting-ip': '203.0.113.2',
          'x-real-ip': '203.0.113.3',
          'x-forwarded-for': '203.0.113.4, 198.51.100.10',
        },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should not let a client rotate its rate-limit identity via a spoofed X-Forwarded-For prefix', () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUST_PROXY_HEADERS', 'true')

      const first = getIP({ headers: { 'x-forwarded-for': '1.1.1.1, 198.51.100.10' } })
      const second = getIP({ headers: { 'x-forwarded-for': '2.2.2.2, 198.51.100.10' } })

      expect(first).toBe('198.51.100.10')
      expect(second).toBe('198.51.100.10')
    })

    it('should honour TRUSTED_PROXY_HOPS when multiple trusted proxies append to X-Forwarded-For', () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUST_PROXY_HEADERS', 'true')
      vi.stubEnv('TRUSTED_PROXY_HOPS', '2')

      const ip = getIP({
        headers: { 'x-forwarded-for': '6.6.6.6, 198.51.100.10, 10.0.0.5' },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should trust CF-Connecting-IP only when TRUST_CLOUDFLARE=true', () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUST_PROXY_HEADERS', 'true')
      vi.stubEnv('TRUST_CLOUDFLARE', 'true')

      const ip = getIP({
        headers: {
          'cf-connecting-ip': '203.0.113.2',
          'x-forwarded-for': '198.51.100.10',
        },
      })

      expect(ip).toBe('203.0.113.2')
    })

    it('should trust X-Real-IP only when TRUST_X_REAL_IP=true', () => {
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('TRUST_PROXY_HEADERS', 'true')

      expect(getIP({ headers: { 'x-real-ip': '203.0.113.3' }, socket: { remoteAddress: '10.0.0.1' } })).toBe('10.0.0.1')

      vi.stubEnv('TRUST_X_REAL_IP', 'true')
      expect(getIP({ headers: { 'x-real-ip': '203.0.113.3' }, socket: { remoteAddress: '10.0.0.1' } })).toBe('203.0.113.3')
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
          'x-forwarded-for': '198.51.100.10',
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
          'x-forwarded-for': '198.51.100.10',
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'crmfy.uz',
        },
        socket: {
          remoteAddress: '10.0.0.1',
        },
      })

      expect(ip).toBe('198.51.100.10')
    })

    it('should ignore the client-controlled RFC7239 Forwarded header', () => {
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

      expect(ip).toBe('10.0.0.1')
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
