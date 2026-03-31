import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '../route'
import Pusher from 'pusher'

interface CircuitBreakerStatus {
  canRetry: boolean
  state: string
  failures: number
}

interface MemoryUsage {
  heapUsed: number
  heapTotal: number
  rss: number
  external: number
  arrayBuffers: number
}

interface MockPusher {
  get: ReturnType<typeof vi.fn>
}

vi.mock('@/lib/server/db/client', () => ({
  prisma: {
    $queryRaw: vi.fn(),
  },
  getCircuitBreakerStatus: vi.fn(),
}))

vi.mock('@/lib/server/redis', () => ({
  redis: {
    ping: vi.fn(),
  },
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
  },
}))

vi.mock('@/lib/server/pusher', () => ({
  getPusherInstance: vi.fn(),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  getIP: vi.fn(),
  rateLimit: vi.fn(),
}))

import { prisma } from '@/lib/server/db/client'
import { redis } from '@/lib/server/redis'
import { logger } from '@/lib/server/logger'
import { getPusherInstance } from '@/lib/server/pusher'
import { getIP, rateLimit } from '@/lib/server/rate-limit'

const mockPrisma = vi.mocked(prisma)
const mockRedis = vi.mocked(redis)
const mockLogger = vi.mocked(logger)
const mockGetPusherInstance = vi.mocked(getPusherInstance)
const mockGetIP = vi.mocked(getIP)
const mockRateLimit = vi.mocked(rateLimit)

function createHealthRequest() {
  return new NextRequest('http://localhost:3000/api/health', {
    headers: {
      'x-health-secret': 'test-health-secret',
    },
  })
}

describe('Health Check API', () => {
  let getCircuitBreakerStatus: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.clearAllMocks()
    delete process.env.npm_package_version
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('HEALTHCHECK_SECRET', 'test-health-secret')
    mockGetIP.mockReturnValue('203.0.113.10')
    mockRateLimit.mockResolvedValue({
      isAllowed: true,
      remaining: 59,
      resetAt: new Date(Date.now() + 60_000),
      reset: 60,
    })

    const mockClient = vi.mocked(await import('@/lib/server/db/client'))
    getCircuitBreakerStatus = mockClient.getCircuitBreakerStatus
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns a shallow public liveness payload without running dependency probes', async () => {
    const request = new NextRequest('http://localhost:3000/api/health')

    const result = await GET(request)
    const data = await result.json()

    expect(result.status).toBe(200)
    expect(data.status).toBe('healthy')
    expect(data.mode).toBe('shallow')
    expect(data.probe).toBe('public')
    expect(data.checks).toBeUndefined()
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
    expect(mockRedis.ping).not.toHaveBeenCalled()
    expect(mockGetPusherInstance).not.toHaveBeenCalled()
    expect(mockRateLimit).toHaveBeenCalled()
  })

  it('returns a shallow local liveness payload without rate limiting localhost probes', async () => {
    mockGetIP.mockReturnValueOnce('127.0.0.1')

    const request = new NextRequest('http://localhost:3000/api/health')
    const result = await GET(request)
    const data = await result.json()

    expect(result.status).toBe(200)
    expect(data.status).toBe('healthy')
    expect(data.mode).toBe('shallow')
    expect(data.probe).toBe('local')
    expect(mockRateLimit).not.toHaveBeenCalled()
  })

  it('returns 429 for shallow requests that exceed the public health limit', async () => {
    mockRateLimit.mockResolvedValueOnce({
      isAllowed: false,
      remaining: 0,
      resetAt: new Date(Date.now() + 60_000),
      reset: 60,
      retryAfter: 60,
    })

    const request = new NextRequest('http://localhost:3000/api/health')
    const result = await GET(request)
    const data = await result.json()

    expect(result.status).toBe(429)
    expect(data.error).toBe('Too many requests')
  })

  describe('Database Check', () => {
    it('should return healthy when database is responsive and fast', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.database.status).toBe('healthy')
      expect(data.checks.database.latencyMs).toBeDefined()
      expect(data.checks.database.latencyMs).toBeLessThan(300)
    })

    it('should return degraded when database is slow', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)

      mockPrisma.$queryRaw.mockImplementation(() =>
        new Promise(resolve =>
          setTimeout(() => resolve([{ '1': 1 }]), 400)
        ) as ReturnType<typeof mockPrisma.$queryRaw>
      )

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.database.status).toBe('degraded')
      expect(data.checks.database.latencyMs).toBeGreaterThanOrEqual(300)
    })

    it('should return unhealthy when database is very slow', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)

      const slowQuery = new Promise(resolve =>
        setTimeout(() => resolve([{ '1': 1 }]), 1100)
      ) as ReturnType<typeof mockPrisma.$queryRaw>
      mockPrisma.$queryRaw.mockReturnValue(slowQuery)

      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.database.status).toBe('unhealthy')
      expect(data.checks.database.latencyMs).toBeGreaterThanOrEqual(1000)
    })

    it('should return unhealthy when circuit breaker is open', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: false, state: 'open', failures: 5 } as CircuitBreakerStatus)

      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.database.status).toBe('unhealthy')
      expect(data.checks.database.error).toContain('Circuit breaker open')
    })

    it('should return unhealthy when database throws error', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      const dbError = new Error('Connection failed')
      mockPrisma.$queryRaw.mockRejectedValue(dbError)

      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.database.status).toBe('unhealthy')
      expect(data.checks.database.error).toBe('Connection failed')
      expect(mockLogger.error).toHaveBeenCalledWith(
        { err: dbError },
        'Health check: Database failed'
      )
    })
  })

  describe('Redis Check', () => {
    it('should return healthy when Redis is responsive and fast', async () => {
      mockRedis.ping.mockResolvedValue('PONG')

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.redis.status).toBe('healthy')
      expect(data.checks.redis.latencyMs).toBeDefined()
      expect(data.checks.redis.latencyMs).toBeLessThan(100)
    })

    it('should return degraded when Redis is slow', async () => {
      mockRedis.ping.mockImplementation(() => new Promise(resolve =>
        setTimeout(() => resolve('PONG'), 200)
      ))

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.redis.status).toBe('degraded')
      expect(data.checks.redis.latencyMs).toBeGreaterThanOrEqual(100)
    })

    it('should return degraded when Redis throws error', async () => {
      const redisError = new Error('Redis connection failed')
      mockRedis.ping.mockRejectedValue(redisError)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.redis.status).toBe('degraded')
      expect(data.checks.redis.error).toBe('Redis unavailable - using database fallback')
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { err: redisError },
        'Health check: Redis unavailable (using DB fallback)'
      )
    })
  })

  describe('Memory Check', () => {
    it('should return healthy when memory usage is normal', async () => {
      const mockMemoryUsage: MemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.memory.status).toBe('healthy')
      expect(data.checks.memory.error).toContain('Heap: 100/200MB')
      expect(data.checks.memory.error).toContain('RSS: 150MB')
    })

    it('should return degraded when RSS memory is high', async () => {
      const mockMemoryUsage: MemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 1200 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.memory.status).toBe('degraded')
    })

    it('should return unhealthy when RSS memory is very high', async () => {
      const mockMemoryUsage: MemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 2200 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.memory.status).toBe('unhealthy')
    })

    it('should return degraded when heap usage percentage is high', async () => {
      const mockMemoryUsage: MemoryUsage = {
        heapUsed: 197 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 500 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.memory.status).toBe('degraded')
    })
  })

  describe('Pusher Check', () => {
    it('should return degraded when Pusher is not configured', async () => {
      mockGetPusherInstance.mockReturnValue(null as unknown as Pusher)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('degraded')
      expect(data.checks.pusher.error).toBe('Pusher not configured')
    })

    it('should return healthy when Pusher is responsive and fast', async () => {
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('healthy')
      expect(data.checks.pusher.latencyMs).toBeDefined()
      expect(data.checks.pusher.latencyMs).toBeLessThan(500)
      expect(mockPusherInstance.get).toHaveBeenCalledWith({ path: '/channels' })
    })

    it('should return degraded when Pusher is slow', async () => {
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockImplementation(() => new Promise(resolve =>
          setTimeout(() => resolve({}), 600)
        )),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('degraded')
      expect(data.checks.pusher.latencyMs).toBeGreaterThanOrEqual(500)
    })

    it('should return degraded when Pusher throws error', async () => {
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockRejectedValue(new Error('Pusher API error')),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('degraded')
      expect(data.checks.pusher.error).toBe('Pusher API error')
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { err: expect.any(Error) },
        'Health check: Pusher failed'
      )
    })
  })

  describe('Overall Status', () => {
    it('should return healthy status when all checks pass', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')

      const mockMemoryUsage: MemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      const mockPusherInstance: MockPusher = { get: vi.fn().mockResolvedValue({}) }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.status).toBe('healthy')
      expect(data.version).toBeDefined()
      expect(data.environment).toBe('test')
      expect(data.timestamp).toBeDefined()
      expect(data.responseTimeMs).toBeDefined()
      expect(data.uptime).toBeDefined()
      expect(data.checks).toBeDefined()
    })

    it('should return degraded status when some checks fail', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockRejectedValue(new Error('Redis down'))

      const mockMemoryUsage: MemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      const mockPusherInstance: MockPusher = { get: vi.fn().mockResolvedValue({}) }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.status).toBe('degraded')
    })

    it('should return unhealthy status when critical checks fail', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 } as CircuitBreakerStatus)
      mockPrisma.$queryRaw.mockRejectedValue(new Error('Database down'))

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
    })

    it('should handle Promise.allSettled rejections', async () => {
      getCircuitBreakerStatus.mockImplementation(() => {
        throw new Error('Circuit breaker error')
      })

      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as MemoryUsage)
      const mockPusherInstance: MockPusher = {
        get: vi.fn().mockResolvedValue({}),
      }
      mockGetPusherInstance.mockReturnValue(mockPusherInstance as unknown as Pusher)

      const result = await GET(createHealthRequest())

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.unknown).toBeDefined()
      expect(data.checks.unknown.status).toBe('unhealthy')
      expect(data.checks.unknown.error).toContain('Circuit breaker error')
    })
  })

  describe('Response Structure', () => {
    it('should include all required fields in response', async () => {
      const result = await GET(createHealthRequest())
      const data = await result.json()

      expect(data).toHaveProperty('status')
      expect(data).toHaveProperty('version')
      expect(data).toHaveProperty('environment')
      expect(data).toHaveProperty('timestamp')
      expect(data).toHaveProperty('responseTimeMs')
      expect(data).toHaveProperty('uptime')
      expect(data).toHaveProperty('checks')

      expect(typeof data.timestamp).toBe('string')
      expect(typeof data.responseTimeMs).toBe('number')
      expect(typeof data.uptime).toBe('number')
      expect(typeof data.checks).toBe('object')
    })

    it('should set version from environment variable', async () => {
      process.env.npm_package_version = '1.2.3'

      const result = await GET(createHealthRequest())
      const data = await result.json()

      expect(data.version).toBe('1.2.3')
    })

    it('should default version to unknown when not set', async () => {
      delete process.env.npm_package_version

      const result = await GET(createHealthRequest())
      const data = await result.json()

      expect(data.version).toBe('unknown')
    })
  })
})
