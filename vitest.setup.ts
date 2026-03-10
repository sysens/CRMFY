/**
 * Vitest Global Setup
 * Bu fayl barcha testlar uchun global mock'larni sozlaydi
 */
import { vi } from 'vitest'

// Mock Session
vi.mock('@/lib/server/auth/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/server/auth/session')>()
  return {
    ...actual,
    getSession: vi.fn(),
    createSession: vi.fn(),
    deleteSession: vi.fn(),
  }
})

vi.mock('@/lib/server/auth/redis-session', () => ({
  getRedisSession: vi.fn(),
  createRedisSession: vi.fn(),
  deleteRedisSession: vi.fn(),
  rotateSession: vi.fn(),
  needsSessionRotation: vi.fn(() => false),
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
process.env.REDIS_URL = 'redis://localhost:6379'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:5432/mock'
process.env.NEXTAUTH_SECRET = 'test-secret-key-for-testing'
process.env.SESSION_SECRET = 'test-session-secret-key'
process.env.WEBFORM_SUBMISSION_SECRET = 'test-webform-submission-secret'

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }),
  })
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
}
