import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Role, type WorkspaceMember, type Workspace } from '@prisma/client'
import { NextRequest } from 'next/server'
import { POST } from '../route'

// Mock dependencies
vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    workspaceMember: {
      findMany: vi.fn(),
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  createSession: vi.fn(),
  setSessionCookie: vi.fn(),
  verifyPassword: vi.fn(),
  getDummyPasswordHash: vi.fn(async () => '$2a$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234'),
  createRefreshToken: vi.fn(),
  setRefreshCookie: vi.fn(),
  clearRefreshCookie: vi.fn(),
  revokeRefreshTokenValue: vi.fn(),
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
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}))

vi.mock('@/lib/server/csrf', () => ({
  generateCsrfToken: vi.fn(() => 'test-csrf-token'),
  setCsrfCookieOnResponse: vi.fn(),
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
}))

import { validateCsrfToken } from '@/lib/server/csrf'
import { clearRefreshCookie, revokeRefreshTokenValue } from '@/lib/server/auth'

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: true })
    const { peekRateLimit, checkRateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(peekRateLimit).mockResolvedValue({ allowed: true, remaining: 10, resetAt: new Date() })
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true, remaining: 9, resetAt: new Date() })
  })

  it('should reject request without valid CSRF token', async () => {
    const { validateCsrfToken } = await import('@/lib/server/csrf')
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: false, reason: 'missing_header' })

    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'password123',
      }),
    })

    const response = await POST(req)
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toContain('Security validation failed')
  })

  it('should reject request when rate limit exceeded', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(rateLimit).mockResolvedValue({
      isAllowed: false,
      reset: 300,
      resetAt: new Date(Date.now() + 300000),
      remaining: 0,
    })

    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        'x-csrf-token': 'test-token',
        'Cookie': 'csrf_token=test-token',
      },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'password123',
      }),
    })

    const response = await POST(req)
    const data = await response.json()

    expect(response.status).toBe(429)
    expect(data.error).toContain('Too many login attempts')
  })

  it('should reject invalid credentials', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')
    const { prisma } = await import('@/lib/server/db')
    const { verifyPassword } = await import('@/lib/server/auth')

    vi.mocked(rateLimit).mockResolvedValue({
      isAllowed: true,
      reset: 900,
      resetAt: new Date(Date.now() + 900000),
      remaining: 4,
    })

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      email: 'test@example.com',
      passwordHash: 'hashed-password',
      name: 'Test User',
      isAdmin: false,
      createdAt: new Date(),
      avatarUrl: null,
      pendingEmail: null,
      dashboardConfig: null,
      kanbanSettings: null,
      emailVerificationToken: null,
      emailVerificationExpires: null,
    })

    vi.mocked(verifyPassword).mockResolvedValue(false)

    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        'x-csrf-token': 'test-token',
        'Cookie': 'csrf_token=test-token',
      },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'wrong-password',
      }),
    })

    const response = await POST(req)
    const data = await response.json()

    expect(response.status).toBe(401)
    expect(data.error).toBe('Invalid credentials')
  })

  it('should successfully login with valid credentials', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')
    const { prisma } = await import('@/lib/server/db')
    const { verifyPassword, createSession } = await import('@/lib/server/auth')

    vi.mocked(rateLimit).mockResolvedValue({
      isAllowed: true,
      reset: 900,
      resetAt: new Date(Date.now() + 900000),
      remaining: 4,
    })

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      email: 'test@example.com',
      passwordHash: 'hashed-password',
      name: 'Test User',
      isAdmin: false,
      createdAt: new Date(),
      avatarUrl: null,
      pendingEmail: null,
      dashboardConfig: null,
      kanbanSettings: null,
      emailVerificationToken: null,
      emailVerificationExpires: null,
    })

    vi.mocked(verifyPassword).mockResolvedValue(true)

    const membership: WorkspaceMember & { workspace: Workspace } = {
      id: 'member-1',
      userId: 'user-1',
      workspaceId: 'workspace-1',
      role: Role.custom,
      createdAt: new Date(),
      branchId: null,
      departmentId: null,
      customRoleId: null,
      lastAssignedAt: null,
      workspace: {
        id: 'workspace-1',
        name: 'Test Workspace',
        createdAt: new Date(),
        expiresAt: null,
        isPaid: false,
        hasBranches: false,
        trialEndsAt: null,
        autoAssignLeads: false,
      },
    }
    vi.mocked(prisma.workspaceMember.findMany).mockResolvedValue([membership])

    vi.mocked(createSession).mockResolvedValue({
      session: {
        id: 'session-1',
        expiresAt: new Date(Date.now() + 86400000),
      },
      ipAddress: '127.0.0.1',
      userAgent: 'test-agent',
    })

    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        'x-csrf-token': 'test-token',
        'Cookie': 'csrf_token=test-token',
      },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'correct-password',
      }),
    })

    const response = await POST(req)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.user).toBeDefined()
    expect(data.user.email).toBe('test@example.com')
    expect(data.workspace).toBeDefined()
  })

  it('revokes stale refresh cookie before issuing a new session', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')
    const { prisma } = await import('@/lib/server/db')
    const { verifyPassword, createSession } = await import('@/lib/server/auth')

    vi.mocked(rateLimit).mockResolvedValue({
      isAllowed: true,
      reset: 900,
      resetAt: new Date(Date.now() + 900000),
      remaining: 4,
    })

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      email: 'test@example.com',
      passwordHash: 'hashed-password',
      name: 'Test User',
      isAdmin: false,
      createdAt: new Date(),
      avatarUrl: null,
      pendingEmail: null,
      dashboardConfig: null,
      kanbanSettings: null,
      emailVerificationToken: null,
      emailVerificationExpires: null,
    })
    vi.mocked(verifyPassword).mockResolvedValue(true)
    vi.mocked(prisma.workspaceMember.findMany).mockResolvedValue([{
      id: 'member-1',
      userId: 'user-1',
      workspaceId: 'workspace-1',
      role: Role.custom,
      createdAt: new Date(),
      branchId: null,
      departmentId: null,
      customRoleId: null,
      lastAssignedAt: null,
      workspace: {
        id: 'workspace-1',
        name: 'Test Workspace',
        createdAt: new Date(),
        expiresAt: null,
        isPaid: false,
        hasBranches: false,
        trialEndsAt: null,
        autoAssignLeads: false,
      },
    } as WorkspaceMember & { workspace: Workspace }])
    vi.mocked(createSession).mockResolvedValue({
      session: {
        id: 'session-1',
        expiresAt: new Date(Date.now() + 86400000),
      },
      ipAddress: '127.0.0.1',
      userAgent: 'test-agent',
    })

    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        'x-csrf-token': 'test-token',
        'Cookie': 'csrf_token=test-token; rid=old-refresh-token',
      },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'correct-password',
      }),
    })

    const response = await POST(req)
    expect(response.status).toBe(200)
    expect(vi.mocked(revokeRefreshTokenValue)).toHaveBeenCalledWith('old-refresh-token')
    expect(vi.mocked(clearRefreshCookie)).toHaveBeenCalled()
  })
  describe('per-account throttling and timing', () => {
    const buildLoginRequest = (email: string, password: string) =>
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: {
          'x-csrf-token': 'test-token',
          'Cookie': 'csrf_token=test-token',
        },
        body: JSON.stringify({ email, password }),
      })

    beforeEach(async () => {
      const { rateLimit } = await import('@/lib/server/rate-limit')
      vi.mocked(rateLimit).mockResolvedValue({
        isAllowed: true,
        reset: 900,
        resetAt: new Date(Date.now() + 900000),
        remaining: 4,
      })
    })

    it('returns 429 when the account has too many failed attempts, even from a fresh IP', async () => {
      const { peekRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword } = await import('@/lib/server/auth')
      vi.mocked(peekRateLimit).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetAt: new Date(Date.now() + 600000),
        retryAfter: 600,
      })

      const response = await POST(buildLoginRequest('Victim@Example.com', 'guess'))
      const data = await response.json()

      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toBe('600')
      expect(data.retryAfter).toBe(600)
      expect(prisma.user.findUnique).not.toHaveBeenCalled()
      expect(verifyPassword).not.toHaveBeenCalled()
      expect(vi.mocked(peekRateLimit).mock.calls[0]?.[1]).toMatchObject({
        maxRequests: 10,
        windowMs: 15 * 60 * 1000,
      })
    })

    it('uses the same account key regardless of email casing', async () => {
      const { peekRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword } = await import('@/lib/server/auth')
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
      vi.mocked(verifyPassword).mockResolvedValue(false)

      await POST(buildLoginRequest('Victim@Example.com', 'guess'))
      await POST(buildLoginRequest('victim@example.com', 'guess'))

      const [first, second] = vi.mocked(peekRateLimit).mock.calls
      expect(first?.[0]).toBeDefined()
      expect(first?.[0]).toBe(second?.[0])
      expect(first?.[0]).not.toContain('victim')
    })

    it('records a failed attempt and verifies against a real-length dummy hash for unknown users', async () => {
      const { checkRateLimit, resetRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword, getDummyPasswordHash } = await import('@/lib/server/auth')
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
      vi.mocked(verifyPassword).mockResolvedValue(false)

      const response = await POST(buildLoginRequest('ghost@example.com', 'guess'))

      expect(response.status).toBe(401)
      expect(getDummyPasswordHash).toHaveBeenCalled()
      const hashUsed = vi.mocked(verifyPassword).mock.calls[0]?.[1]
      expect(hashUsed).toHaveLength(60)
      expect(checkRateLimit).toHaveBeenCalledTimes(1)
      expect(resetRateLimit).not.toHaveBeenCalled()
    })

    it('records a failed attempt for a wrong password and resets the counter after success', async () => {
      const { checkRateLimit, resetRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword, createSession } = await import('@/lib/server/auth')
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        passwordHash: 'hashed-password',
        name: 'Test User',
        isAdmin: false,
        createdAt: new Date(),
        avatarUrl: null,
        pendingEmail: null,
        dashboardConfig: null,
        kanbanSettings: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      } as never)

      vi.mocked(verifyPassword).mockResolvedValueOnce(false)
      const failed = await POST(buildLoginRequest('test@example.com', 'wrong'))
      expect(failed.status).toBe(401)
      expect(checkRateLimit).toHaveBeenCalledTimes(1)

      vi.mocked(verifyPassword).mockResolvedValueOnce(true)
      vi.mocked(prisma.workspaceMember.findMany).mockResolvedValue([{
        workspaceId: 'workspace-1',
        role: Role.custom,
        workspace: { id: 'workspace-1', name: 'Test Workspace' },
        customRole: null,
      }] as never)
      vi.mocked(createSession).mockResolvedValue({
        session: { id: 'session-1', expiresAt: new Date(Date.now() + 86400000) },
        ipAddress: '127.0.0.1',
        userAgent: 'test-agent',
      })

      const succeeded = await POST(buildLoginRequest('test@example.com', 'right'))
      expect(succeeded.status).toBe(200)
      expect(resetRateLimit).toHaveBeenCalledTimes(1)
    })
  })
})
