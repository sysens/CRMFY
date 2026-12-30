import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Workspace, User } from '@prisma/client'

interface MockUser {
  id: string
  email: string
  passwordHash?: string | null
  name?: string | null
  isAdmin?: boolean
}

interface MockSession {
  id: string
  userId: string
  workspaceId?: string | null
  expiresAt: Date
}

interface MockWorkspace extends Partial<Workspace> {
  id: string
  name: string
}

interface MockMembership {
  role: string
  workspaceId?: string
  userId?: string
}

interface MockAuth {
  user: MockUser
  session: MockSession
  workspace?: MockWorkspace
  membership?: MockMembership
}

interface MockTransactionClient {
  user: {
    create: ReturnType<typeof vi.fn>
  }
  workspace: {
    create: ReturnType<typeof vi.fn>
  }
  workspaceMember: {
    create: ReturnType<typeof vi.fn>
  }
}

interface SessionResult {
  session: MockSession
  user: MockUser
  workspace: MockWorkspace
  membership: MockMembership
}

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
  createSession: vi.fn(),
  setSessionCookie: vi.fn(),
  createRefreshToken: vi.fn(),
  setRefreshCookie: vi.fn(),
  clearSessionCookie: vi.fn(),
  clearRefreshCookie: vi.fn(),
  revokeRefreshTokenValue: vi.fn(),
  deleteSession: vi.fn(),
  getSessionId: vi.fn(),
  getRefreshToken: vi.fn(),
  hashPassword: vi.fn(),
  verifyPassword: vi.fn().mockImplementation((pw, hash) => Promise.resolve(hash === `hashed_${pw}`)),
  getDummyPasswordHash: vi.fn(async () => '$2a$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234'),
}))

vi.mock('@/lib/server/auth/password', () => ({
  hashPassword: vi.fn((pw) => Promise.resolve(`hashed_${pw}`)),
  verifyPassword: vi.fn().mockImplementation((pw, hash) => Promise.resolve(hash === `hashed_${pw}`)),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    session: {
      create: vi.fn(),
    },
    workspace: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    workspaceMember: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(),
  getIP: vi.fn(() => '127.0.0.1'),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
  checkRateLimit: vi.fn(async () => ({ allowed: true, remaining: 9, resetAt: new Date() })),
  peekRateLimit: vi.fn(async () => ({ allowed: true, remaining: 10, resetAt: new Date() })),
  resetRateLimit: vi.fn(async () => undefined),
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}))

vi.mock('@/lib/server/csrf', () => ({
  generateCsrfToken: vi.fn(),
  setCsrfCookieOnResponse: vi.fn(),
  clearCsrfToken: vi.fn(),
  validateCsrfToken: vi.fn(),
}))

vi.mock('@/lib/server/email-validation', () => ({
  validateEmailDomain: vi.fn(() => ({ valid: true })),
}))

vi.mock('@/lib/server/workspace-provisioning', () => ({
  buildWorkspaceSettingsData: vi.fn(() => ({})),
  ensureIndustryDefaultPipeline: vi.fn(async () => null),
}))

vi.mock('@/lib/email-validation', () => ({
  isAllowedEmailDomain: vi.fn(() => true),
  EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE: "Bu email domeni qabul qilinmaydi.",
}))

vi.mock('@/lib/server/password-policy', () => ({
  validatePassword: vi.fn(() => ({ valid: true })),
}))

vi.mock('@/lib/server/custom-roles', () => ({
  ensureWorkspaceAdminRole: vi.fn(() => Promise.resolve({ id: 'admin-role-id', name: 'admin' })),
}))

vi.mock('@/lib/server/audit-logger', () => ({
  createAuditLog: vi.fn(),
  AuditAction: {
    USER_REGISTERED: 'USER_REGISTERED',
  },
}))

describe('Auth API', () => {
  beforeEach(async () => {
    vi.clearAllMocks()

    // Setup default mocks
    const { rateLimit } = await import('@/lib/server/rate-limit')
    const { validateCsrfToken } = await import('@/lib/server/csrf')
    vi.mocked(rateLimit).mockResolvedValue({
      isAllowed: true,
      remaining: 4,
      resetAt: new Date(Date.now() + 900000),
      reset: 900,
    })
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: true })
  })

  describe('POST /api/auth/login', () => {
    it('should return 400 for missing credentials', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })

      const { POST } = await import('@/app/api/auth/login/route')
      const response = await POST(req)

      expect(response.status).toBe(400)
    })

    it('should return 401 for wrong password', async () => {
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword } = await import('@/lib/server/auth')

      // Mock user exists but password verification fails
        const mockUser: MockUser = {
          id: 'user-1',
          email: 'test@example.com',
          passwordHash: 'hashed-password',
          name: 'Test User',
          isAdmin: false,
        }
        vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser as unknown as User)

      // Mock password verification to return false
      vi.mocked(verifyPassword).mockResolvedValue(false)

      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'test@example.com',
          password: 'wrong-password',
        }),
      })

      const { POST } = await import('@/app/api/auth/login/route')
      const response = await POST(req)

      expect(response.status).toBe(401)
      const data = await response.json()
      expect(data.error).toBe("Email yoki parol noto'g'ri")
    })
  })

  describe('POST /api/auth/register', () => {
    it('should create user with valid data', async () => {
      const { prisma } = await import('@/lib/server/db')
      const { createSession } = await import('@/lib/server/auth')

      vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
        vi.mocked(prisma.$transaction).mockImplementation(async (callback) => {
          const txClient: MockTransactionClient = {
            user: {
              create: vi.fn().mockResolvedValue({
                id: 'new-user',
                email: 'new@test.com',
                name: 'New User',
              })
            },
            workspace: {
              create: vi.fn().mockResolvedValue({
                id: 'new-workspace',
                name: 'My Workspace',
              })
            },
            workspaceMember: {
              create: vi.fn().mockResolvedValue({
                id: 'new-membership',
                workspaceId: 'new-workspace',
                userId: 'new-user',
                role: 'admin',
              })
            }
          }
          return (callback as unknown as (tx: MockTransactionClient) => Promise<unknown>)(txClient)
        })

        const sessionResult: SessionResult = {
          session: {
            id: 'session-123',
            userId: 'new-user',
            workspaceId: 'new-workspace',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
          user: {
            id: 'new-user',
            email: 'new@test.com',
            name: 'New User',
          },
          workspace: {
            id: 'new-workspace',
            name: 'My Workspace',
          },
          membership: {
            role: 'admin',
          },
        }
        vi.mocked(createSession).mockResolvedValue(sessionResult as unknown as ReturnType<typeof createSession> extends Promise<infer T> ? T : never)

      const req = new NextRequest('http://localhost:3000/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'new@test.com',
          password: 'SecurePass123!',
          name: 'New User',
        }),
      })

      const { POST } = await import('@/app/api/auth/register/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })

    it('should reject duplicate email', async () => {
      const { prisma } = await import('@/lib/server/db')

        const existingUser: MockUser = {
          id: 'existing',
          email: 'existing@test.com',
        }
        vi.mocked(prisma.user.findUnique).mockResolvedValue(existingUser as User)

      const req = new NextRequest('http://localhost:3000/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'existing@test.com',
          password: 'SecurePass123!',
          name: 'Test',
        }),
      })

      const { POST } = await import('@/app/api/auth/register/route')
      const response = await POST(req)

      expect(response.status).toBe(400)
    })
  })

  describe('POST /api/auth/logout', () => {
    it('should clear session', async () => {
      const { getAuth } = await import('@/lib/server/auth')

        const mockAuth: MockAuth = {
          user: { id: 'user-1', email: 'test@test.com' },
          session: { id: 'sess-1', userId: 'user-1', expiresAt: new Date() },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

      const req = new NextRequest('http://localhost:3000/api/auth/logout', {
        method: 'POST',
      })

      const { POST } = await import('@/app/api/auth/logout/route')
      const response = await POST(req)

      expect(response.status).toBe(200)
    })
  })
})
