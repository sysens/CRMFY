/**
 * Vitest Global Setup
 * Bu fayl barcha testlar uchun global mock'larni sozlaydi
 */
import { vi } from 'vitest'

// Mock Redis
vi.mock('@/lib/server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    expire: vi.fn(),
    incr: vi.fn(),
    decr: vi.fn(),
  },
  getRedis: vi.fn(() => ({
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    expire: vi.fn(),
  })),
}))

// Mock Rate Limiter
vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn().mockResolvedValue({ isAllowed: true, retryAfter: 0 }),
  rateLimitByKey: vi.fn().mockResolvedValue({ isAllowed: true }),
  getIP: vi.fn(() => '127.0.0.1'),
}))

// Mock Logger
vi.mock('@/lib/server/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    child: vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    })),
  },
}))

// Mock CSRF
vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => true),
  isMutatingMethod: vi.fn((method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
  generateCsrfToken: vi.fn(() => 'mock-csrf-token'),
}))

// Mock Session
vi.mock('@/lib/server/auth/session', () => ({
  getSession: vi.fn(),
  createSession: vi.fn(),
  deleteSession: vi.fn(),
}))

vi.mock('@/lib/server/auth/redis-session', () => ({
  getRedisSession: vi.fn(),
  createRedisSession: vi.fn(),
  deleteRedisSession: vi.fn(),
  rotateSession: vi.fn(),
  needsSessionRotation: vi.fn(() => false),
}))

// Mock Cache
vi.mock('@/lib/server/cache', () => ({
  getCached: vi.fn((key: string, fn: () => Promise<unknown>) => fn()),
  invalidateTag: vi.fn(),
  invalidateCache: vi.fn(),
}))

// Mock Pusher
vi.mock('@/lib/server/pusher', () => ({
  broadcastToWorkspace: vi.fn(),
  sendRealtimeNotification: vi.fn(),
}))

// Mock Audit
vi.mock('@/lib/server/audit', () => ({
  createAuditLog: vi.fn(),
}))

// Mock Sentry
vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  withScope: vi.fn((fn: (scope: unknown) => void) => fn({})),
}))

// Environment variables for tests
process.env.UPSTASH_REDIS_REST_URL = 'https://mock-redis.upstash.io'
process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:5432/mock'
process.env.NEXTAUTH_SECRET = 'test-secret-key-for-testing'
