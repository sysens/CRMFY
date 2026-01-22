import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { GET } from '../route'
import { NextRequest } from 'next/server'

// Mock dependencies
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

import { prisma } from '@/lib/server/db/client'
import { redis } from '@/lib/server/redis'
import { logger } from '@/lib/server/logger'
import { getPusherInstance } from '@/lib/server/pusher'
import Pusher from 'pusher'

// Get mocked versions
const mockPrisma = vi.mocked(prisma)
const mockRedis = vi.mocked(redis)
const mockLogger = vi.mocked(logger)
const mockGetPusherInstance = vi.mocked(getPusherInstance)

describe('Health Check API', () => {
  let getCircuitBreakerStatus: any

  beforeEach(async () => {
    vi.clearAllMocks()
    // Reset process.env
    delete process.env.npm_package_version
    vi.stubEnv('NODE_ENV', 'test')

    // Get the mocked function
    const mockClient = vi.mocked(await import('@/lib/server/db/client'))
    getCircuitBreakerStatus = mockClient.getCircuitBreakerStatus
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('Database Check', () => {
    it('should return healthy when database is responsive and fast', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.database.status).toBe('healthy')
      expect(data.checks.database.latencyMs).toBeDefined()
      expect(data.checks.database.latencyMs).toBeLessThan(300)
    })

    it('should return degraded when database is slow', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })

      // Mock with delay using setTimeout but cast to PrismaPromise
      mockPrisma.$queryRaw.mockImplementation(() =>
        new Promise(resolve =>
          setTimeout(() => resolve([{ '1': 1 }]), 400)
        ) as any // Cast to satisfy PrismaPromise typing
      )

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.database.status).toBe('degraded')
      expect(data.checks.database.latencyMs).toBeGreaterThanOrEqual(300)
    })

    it('should return unhealthy when database is very slow', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })

      // Mock a very slow database response
      const slowQuery = new Promise(resolve =>
        setTimeout(() => resolve([{ '1': 1 }]), 1100)
      ) as any // Cast to satisfy PrismaPromise typing
      mockPrisma.$queryRaw.mockReturnValue(slowQuery)

      // Mock other dependencies to be healthy
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(503) // Unhealthy status means overall service is unhealthy
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.database.status).toBe('unhealthy')
      expect(data.checks.database.latencyMs).toBeGreaterThanOrEqual(1000)
    })

    it('should return unhealthy when circuit breaker is open', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: false, state: 'open', failures: 5 })

      // Mock other dependencies to be healthy
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(503) // Unhealthy status means overall service is unhealthy
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.database.status).toBe('unhealthy')
      expect(data.checks.database.error).toContain('Circuit breaker open')
    })

    it('should return unhealthy when database throws error', async () => {
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      const dbError = new Error('Connection failed')
      mockPrisma.$queryRaw.mockRejectedValue(dbError)

      // Mock other dependencies to be healthy
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(503) // Unhealthy status means overall service is unhealthy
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

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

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

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.redis.status).toBe('degraded')
      expect(data.checks.redis.latencyMs).toBeGreaterThanOrEqual(100)
    })

    it('should return degraded when Redis throws error', async () => {
      const redisError = new Error('Redis connection failed')
      mockRedis.ping.mockRejectedValue(redisError)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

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
      // Mock normal memory usage
      const mockMemoryUsage = {
        heapUsed: 100 * 1024 * 1024, // 100MB
        heapTotal: 200 * 1024 * 1024, // 200MB
        rss: 150 * 1024 * 1024, // 150MB
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.memory.status).toBe('healthy')
      expect(data.checks.memory.error).toContain('Heap: 100/200MB')
      expect(data.checks.memory.error).toContain('RSS: 150MB')
    })

    it('should return degraded when RSS memory is high', async () => {
      const mockMemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 1200 * 1024 * 1024, // 1.2GB - above 1GB threshold
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.memory.status).toBe('degraded')
    })

    it('should return unhealthy when RSS memory is very high', async () => {
      const mockMemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 2200 * 1024 * 1024, // 2.2GB - above 2GB threshold
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(503) // Unhealthy status means overall service is unhealthy
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.memory.status).toBe('unhealthy')
    })

    it('should return degraded when heap usage percentage is high', async () => {
      const mockMemoryUsage = {
        heapUsed: 197 * 1024 * 1024, // 197MB used
        heapTotal: 200 * 1024 * 1024, // 200MB total (98.5% usage)
        rss: 500 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      }
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.memory.status).toBe('degraded')
    })
  })

  describe('Pusher Check', () => {
    it('should return degraded when Pusher is not configured', async () => {
      mockGetPusherInstance.mockReturnValue(null as any as Pusher)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      })

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('degraded')
      expect(data.checks.pusher.error).toBe('Pusher not configured')
    })

    it('should return healthy when Pusher is responsive and fast', async () => {
      const mockPusher = {
        get: vi.fn().mockResolvedValue({}),
      } as any as Pusher
      mockGetPusherInstance.mockReturnValue(mockPusher)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as any)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('healthy')
      expect(data.checks.pusher.latencyMs).toBeDefined()
      expect(data.checks.pusher.latencyMs).toBeLessThan(500)
      expect(mockPusher.get).toHaveBeenCalledWith({ path: '/channels' })
    })

    it('should return degraded when Pusher is slow', async () => {
      const mockPusher = {
        get: vi.fn().mockImplementation(() => new Promise(resolve =>
          setTimeout(() => resolve({}), 600)
        )),
      } as any as Pusher
      mockGetPusherInstance.mockReturnValue(mockPusher)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as any)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.checks.pusher.status).toBe('degraded')
      expect(data.checks.pusher.latencyMs).toBeGreaterThanOrEqual(500)
    })

    it('should return degraded when Pusher throws error', async () => {
      const mockPusher = {
        get: vi.fn().mockRejectedValue(new Error('Pusher API error')),
      } as any as Pusher
      mockGetPusherInstance.mockReturnValue(mockPusher)

      // Mock other dependencies to be healthy
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as any)

      const result = await GET()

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
      // Setup all healthy responses
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockResolvedValue('PONG')

      const mockMemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as any
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      const mockPusher = { get: vi.fn().mockResolvedValue({}) } as any as Pusher
      mockGetPusherInstance.mockReturnValue(mockPusher)

      const result = await GET()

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
      // Setup mixed responses - database healthy, Redis fails
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockResolvedValue([{ '1': 1 }])
      mockRedis.ping.mockRejectedValue(new Error('Redis down'))

      const mockMemoryUsage = {
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as any
      vi.spyOn(process, 'memoryUsage').mockReturnValue(mockMemoryUsage)

      const mockPusher = { get: vi.fn().mockResolvedValue({}) } as any as Pusher
      mockGetPusherInstance.mockReturnValue(mockPusher)

      const result = await GET()

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.status).toBe('degraded')
    })

    it('should return unhealthy status when critical checks fail', async () => {
      // Setup database failure (critical)
      getCircuitBreakerStatus.mockReturnValue({ canRetry: true, state: 'closed', failures: 0 })
      mockPrisma.$queryRaw.mockRejectedValue(new Error('Database down'))

      const result = await GET()

      expect(result.status).toBe(503) // Service Unavailable
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
    })

    it('should handle Promise.allSettled rejections', async () => {
      // Mock one dependency to completely fail
      getCircuitBreakerStatus.mockImplementation(() => {
        throw new Error('Circuit breaker error')
      })

      // Mock other dependencies to avoid their errors
      mockRedis.ping.mockResolvedValue('PONG')
      vi.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 200 * 1024 * 1024,
        rss: 150 * 1024 * 1024,
        external: 0,
        arrayBuffers: 0
      } as any)
      mockGetPusherInstance.mockReturnValue({
        get: vi.fn().mockResolvedValue({}),
      } as any)

      const result = await GET()

      expect(result.status).toBe(503) // Unhealthy status means overall service is unhealthy
      const data = await result.json()
      expect(data.status).toBe('unhealthy')
      expect(data.checks.unknown).toBeDefined()
      expect(data.checks.unknown.status).toBe('unhealthy')
      expect(data.checks.unknown.error).toContain('Circuit breaker error')
    })
  })

  describe('Response Structure', () => {
    it('should include all required fields in response', async () => {
      const result = await GET()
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

      const result = await GET()
      const data = await result.json()

      expect(data.version).toBe('1.2.3')
    })

    it('should default version to unknown when not set', async () => {
      delete process.env.npm_package_version

      const result = await GET()
      const data = await result.json()

      expect(data.version).toBe('unknown')
    })
  })
})