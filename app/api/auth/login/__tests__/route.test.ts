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
  deleteSession: vi.fn(),
  getSessionId: vi.fn((req: NextRequest) => req.cookies.get('sid')?.value),
}))

vi.mock('@/lib/server/rate-limit', () => ({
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
import { prisma } from '@/lib/server/db'
import {
  clearRefreshCookie,
  createRefreshToken,
  createSession,
  deleteSession,
  revokeRefreshTokenValue,
  setRefreshCookie,
  setSessionCookie,
  verifyPassword,
} from '@/lib/server/auth'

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
    // fetchWithCsrf tokenni aynan shu so'z bo'yicha yangilab, so'rovni qayta yuboradi
    expect(data.error).toMatch(/csrf/i)
  })

  it('should reject request when rate limit exceeded', async () => {
    const { peekRateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(peekRateLimit).mockResolvedValueOnce({
      allowed: false,
      resetAt: new Date(Date.now() + 300000),
      remaining: 0,
      retryAfter: 300,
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
    expect(data.error).toContain("Juda ko'p urinish")
    expect(data.retryAfter).toBe(300)
    expect(response.headers.get('Retry-After')).toBe('300')
    expect(peekRateLimit).toHaveBeenCalledWith('127.0.0.1', expect.objectContaining({ maxRequests: 30 }))
  })

  it('should reject invalid credentials', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { verifyPassword } = await import('@/lib/server/auth')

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
    expect(data.error).toBe("Email yoki parol noto'g'ri")
  })

  it('should successfully login with valid credentials', async () => {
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

  describe('sessions', () => {
    const expiresAt = new Date(Date.now() + 86400000)
    const login = (body: Record<string, unknown> = {}, cookie = 'csrf_token=test-token') =>
      POST(new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'x-csrf-token': 'test-token', Cookie: cookie },
        body: JSON.stringify({ email: 'test@example.com', password: 'right', ...body }),
      }))

    beforeEach(() => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1', email: 'test@example.com', passwordHash: 'hash', name: null, isAdmin: false,
      } as never)
      vi.mocked(verifyPassword).mockResolvedValue(true)
      vi.mocked(createRefreshToken).mockResolvedValue({ token: 'refresh', expiresAt } as never)
      vi.mocked(createSession).mockResolvedValue({
        session: { id: 'session-1', expiresAt }, ipAddress: '127.0.0.1', userAgent: 'test-agent',
      })
      vi.mocked(prisma.workspaceMember.findMany).mockResolvedValue([{
        workspaceId: 'workspace-1',
        role: Role.custom,
        workspace: { id: 'workspace-1', name: 'Test Workspace' },
        customRole: null,
      }] as never)
    })

    it('boshqa qurilmalarni chiqarib yubormaydi, faqat shu brauzerning eski sessiyasini o\'chiradi', async () => {
      const response = await login({}, 'csrf_token=test-token; sid=old-session')

      expect(response.status).toBe(200)
      expect(createSession).toHaveBeenCalledWith('user-1', 'workspace-1', expect.anything(), {
        invalidateExisting: false,
        browserSession: true,
      })
      expect(deleteSession).toHaveBeenCalledTimes(1)
      expect(deleteSession).toHaveBeenCalledWith('old-session')
    })

    it('"Eslab qolish" belgilanmasa cookie brauzer yopilguncha yashaydi', async () => {
      await login({ rememberMe: false })
      expect(setSessionCookie).toHaveBeenLastCalledWith(expect.anything(), 'session-1', null, expect.anything())
      expect(setRefreshCookie).not.toHaveBeenCalled()

      await login({ rememberMe: true })
      expect(createSession).toHaveBeenLastCalledWith('user-1', 'workspace-1', expect.anything(), {
        invalidateExisting: false,
        browserSession: false,
      })
      expect(setSessionCookie).toHaveBeenLastCalledWith(expect.anything(), 'session-1', expiresAt, expect.anything())
      expect(setRefreshCookie).toHaveBeenCalledTimes(1)
    })

    it('ish maydoni qolmagan foydalanuvchi ham tizimga kiradi', async () => {
      vi.mocked(prisma.workspaceMember.findMany).mockResolvedValue([])

      const response = await login()

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ workspace: null, membership: null })
      expect(createSession).toHaveBeenCalledWith('user-1', null, expect.anything(), expect.anything())
    })

    it('begona ish maydoni so\'ralsa 403 qaytaradi', async () => {
      const response = await login({ workspaceId: 'workspace-2' })

      expect(response.status).toBe(403)
      expect(createSession).not.toHaveBeenCalled()
    })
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

    it('returns 429 when the account has too many failed attempts, even from a fresh IP', async () => {
      const { peekRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword } = await import('@/lib/server/auth')
      vi.mocked(peekRateLimit)
        .mockResolvedValueOnce({ allowed: true, remaining: 30, resetAt: new Date() })
        .mockResolvedValueOnce({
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
      expect(vi.mocked(peekRateLimit).mock.calls[1]?.[1]).toMatchObject({
        maxRequests: 10,
        windowMs: 15 * 60 * 1000,
      })
    })

    it.each([
      { password: 'wrong', limiter: 'IP', retryAfter: 300 },
      { password: 'wrong', limiter: 'account', retryAfter: 600 },
      { password: 'right', limiter: 'IP', retryAfter: 300 },
      { password: 'right', limiter: 'account', retryAfter: 600 },
    ])('answers 429 to the $password password when parallel guesses used up the $limiter limit', async ({ password, limiter, retryAfter }) => {
      const { checkRateLimit, peekRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword, createSession } = await import('@/lib/server/auth')
      const open = { allowed: true, remaining: 1, resetAt: new Date() }
      const full = { allowed: false, remaining: 0, resetAt: new Date(), retryAfter }
      const after = limiter === 'IP' ? [full, open] : [open, full]
      vi.mocked(peekRateLimit).mockResolvedValueOnce(open).mockResolvedValueOnce(open)
      for (const result of after) {
        vi.mocked(password === 'right' ? peekRateLimit : checkRateLimit).mockResolvedValueOnce(result)
      }
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'user-1', passwordHash: 'hash' } as never)
      vi.mocked(verifyPassword).mockResolvedValueOnce(password === 'right')

      const response = await POST(buildLoginRequest('test@example.com', password))

      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toBe(String(retryAfter))
      expect(createSession).not.toHaveBeenCalled()
    })

    it('uses the same account key regardless of email casing', async () => {
      const { peekRateLimit } = await import('@/lib/server/rate-limit')
      const { prisma } = await import('@/lib/server/db')
      const { verifyPassword } = await import('@/lib/server/auth')
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
      vi.mocked(verifyPassword).mockResolvedValue(false)

      await POST(buildLoginRequest('Victim@Example.com', 'guess'))
      await POST(buildLoginRequest('victim@example.com', 'guess'))

      // Har bir so'rovda birinchi peek — IP, ikkinchisi — account limiti.
      const [, first, , second] = vi.mocked(peekRateLimit).mock.calls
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
      expect(checkRateLimit).toHaveBeenCalledTimes(2)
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
      expect(checkRateLimit).toHaveBeenCalledWith('127.0.0.1', expect.objectContaining({ keyPrefix: 'ratelimit:login:ip' }))
      expect(checkRateLimit).toHaveBeenCalledTimes(2)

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
      // Muvaffaqiyatli login IP limitini sarflamaydi va uni tozalamaydi.
      expect(checkRateLimit).toHaveBeenCalledTimes(2)
      expect(resetRateLimit).toHaveBeenCalledTimes(1)
      expect(resetRateLimit).toHaveBeenCalledWith(expect.any(String), 'ratelimit:login:account')
    })
  })
})
