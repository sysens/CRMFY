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
  createRefreshToken: vi.fn(),
  setRefreshCookie: vi.fn(),
  clearRefreshCookie: vi.fn(),
  revokeRefreshTokenValue: vi.fn(),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(),
  getIP: vi.fn(() => '127.0.0.1'),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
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
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: true })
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
})
