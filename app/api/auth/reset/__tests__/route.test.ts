import { type Prisma } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { POST } from '../route'

const txUserUpdate = vi.fn()
const txTokenUpdate = vi.fn()
const txTokenDeleteMany = vi.fn()
const txOnboardingDeleteMany = vi.fn()

type ResetTransactionClient = Pick<Prisma.TransactionClient, 'user' | 'passwordResetToken' | 'onboardingToken'>

const resetTransactionClient: ResetTransactionClient = {
  user: {
    update: txUserUpdate,
  } as Pick<Prisma.TransactionClient['user'], 'update'> as Prisma.TransactionClient['user'],
  passwordResetToken: {
    update: txTokenUpdate,
    deleteMany: txTokenDeleteMany,
  } as Pick<Prisma.TransactionClient['passwordResetToken'], 'update' | 'deleteMany'> as Prisma.TransactionClient['passwordResetToken'],
  onboardingToken: {
    deleteMany: txOnboardingDeleteMany,
  } as Pick<Prisma.TransactionClient['onboardingToken'], 'deleteMany'> as Prisma.TransactionClient['onboardingToken'],
}

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  getIP: vi.fn(() => '127.0.0.1'),
  checkRateLimit: vi.fn(),
  getRateLimitHeaders: vi.fn(() => ({ 'X-RateLimit-Limit': '10', 'X-RateLimit-Remaining': '9' })),
  resetRateLimit: vi.fn(async () => undefined),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/password-policy', () => ({
  validatePassword: vi.fn(() => ({ valid: true })),
}))

vi.mock('@/lib/server/auth', () => ({
  clearSessionCookie: vi.fn(),
  clearRefreshCookie: vi.fn(),
  hashPassword: vi.fn(async () => 'hashed-password'),
  hashToken: vi.fn(() => 'hashed-reset-token'),
  invalidateAllUserSessions: vi.fn(async () => undefined),
  revokeRefreshTokenValue: vi.fn(async () => undefined),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    passwordResetToken: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

describe('POST /api/auth/reset', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    txUserUpdate.mockResolvedValue({ email: 'User@Example.com' })

    const { validateCsrfToken } = await import('@/lib/server/csrf')
    const { checkRateLimit, getIP, getRateLimitHeaders } = await import('@/lib/server/rate-limit')
    const { validatePassword } = await import('@/lib/server/password-policy')
    const { prisma } = await import('@/lib/server/db')

    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: true })
    vi.mocked(getIP).mockReturnValue('127.0.0.1')
    vi.mocked(getRateLimitHeaders).mockReturnValue({ 'X-RateLimit-Limit': '10', 'X-RateLimit-Remaining': '9' })
    vi.mocked(validatePassword).mockReturnValue({ valid: true })
    vi.mocked(checkRateLimit)
      .mockReset()
      .mockResolvedValueOnce({ allowed: true, remaining: 9, resetAt: new Date(Date.now() + 10000) })
      .mockResolvedValueOnce({ allowed: true, remaining: 4, resetAt: new Date(Date.now() + 10000) })

    vi.mocked(prisma.$transaction).mockImplementation(async <TResult>(
      callback: (tx: Prisma.TransactionClient) => Promise<TResult>
    ) => callback(resetTransactionClient as Prisma.TransactionClient))
  })

  it('returns 403 when csrf token is invalid', async () => {
    const { validateCsrfToken } = await import('@/lib/server/csrf')
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: false, reason: 'missing_header' })

    const req = new NextRequest('http://localhost:3000/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token: 'a'.repeat(64), password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(403)
  })

  it('returns 400 for invalid token format', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token: 'bad-token', password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
  })

  it('returns 429 when ip rate limit is exceeded', async () => {
    const { checkRateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(checkRateLimit)
      .mockReset()
      .mockResolvedValueOnce({
        allowed: false,
        remaining: 0,
        retryAfter: 60,
        resetAt: new Date(Date.now() + 60000),
      })

    const req = new NextRequest('http://localhost:3000/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token: 'a'.repeat(64), password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(429)
  })

  it('returns 400 for invalid or expired token', async () => {
    const { prisma } = await import('@/lib/server/db')
    vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue(null)

    const req = new NextRequest('http://localhost:3000/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token: 'a'.repeat(64), password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
  })

  it('resets password and invalidates active sessions', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { invalidateAllUserSessions, clearSessionCookie } = await import('@/lib/server/auth')

    vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue({
      id: 'reset-1',
      userId: 'user-1',
      tokenHash: 'hashed-reset-token',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
    })

    const req = new NextRequest('http://localhost:3000/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token: 'a'.repeat(64), password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.ok).toBe(true)
    expect(txUserUpdate).toHaveBeenCalledOnce()
    expect(txTokenUpdate).toHaveBeenCalledOnce()
    expect(txTokenDeleteMany).toHaveBeenCalledOnce()
    expect(txOnboardingDeleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1', usedAt: null } })
    expect(invalidateAllUserSessions).toHaveBeenCalledWith('user-1')
    expect(clearSessionCookie).toHaveBeenCalled()
  })

  it('unlocks the login limit of that account only', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { resetRateLimit } = await import('@/lib/server/rate-limit')
    const { getLoginAccountRateLimitId } = await import('@/lib/server/auth/login-rate-limit')

    vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue({
      id: 'reset-1',
      userId: 'user-1',
      tokenHash: 'hashed-reset-token',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
    })

    const res = await POST(new NextRequest('http://localhost:3000/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token: 'a'.repeat(64), password: 'StrongPass!123' }),
    }))

    expect(res.status).toBe(200)
    expect(resetRateLimit).toHaveBeenCalledTimes(1)
    expect(resetRateLimit).toHaveBeenCalledWith(
      getLoginAccountRateLimitId('user@example.com'),
      'ratelimit:login:account'
    )
  })
})
