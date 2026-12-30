import { type Prisma } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { POST } from '../route'

const txUserUpdate = vi.fn()
const txTokenUpdate = vi.fn()
const txTokenDeleteMany = vi.fn()
const txOnboardingDeleteMany = vi.fn()
const txSessionDeleteMany = vi.fn()

type ResetTransactionClient = Pick<Prisma.TransactionClient, 'user' | 'passwordResetToken' | 'onboardingToken' | 'session'>

const resetTransactionClient: ResetTransactionClient = {
  user: {
    update: txUserUpdate,
  } as Pick<Prisma.TransactionClient['user'], 'update'> as Prisma.TransactionClient['user'],
  passwordResetToken: {
    updateMany: txTokenUpdate,
    deleteMany: txTokenDeleteMany,
  } as Pick<Prisma.TransactionClient['passwordResetToken'], 'updateMany' | 'deleteMany'> as Prisma.TransactionClient['passwordResetToken'],
  onboardingToken: {
    deleteMany: txOnboardingDeleteMany,
  } as Pick<Prisma.TransactionClient['onboardingToken'], 'deleteMany'> as Prisma.TransactionClient['onboardingToken'],
  session: {
    deleteMany: txSessionDeleteMany,
  } as Pick<Prisma.TransactionClient['session'], 'deleteMany'> as Prisma.TransactionClient['session'],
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
    txTokenUpdate.mockResolvedValue({ count: 1 })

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
    expect(txSessionDeleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } })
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

  const validBody = { token: 'a'.repeat(64), password: 'StrongPass!123' }
  const send = (body: unknown, headers: Record<string, string> = {}) =>
    POST(
      new NextRequest('http://localhost:3000/api/auth/reset', {
        method: 'POST',
        headers,
        body: typeof body === 'string' ? body : JSON.stringify(body),
      })
    )

  it.each([
    ['a broken token', { ...validBody, token: 'g'.repeat(64) }, "Havola yaroqsiz yoki muddati o'tgan"],
    ['no token', { password: 'StrongPass!123' }, "Havola yaroqsiz yoki muddati o'tgan"],
    ['no password', { token: validBody.token }, "Kiritilgan ma'lumotlar noto'g'ri"],
    ['a password over 128 characters', { ...validBody, password: 'a'.repeat(129) }, "Kiritilgan ma'lumotlar noto'g'ri"],
    ['broken JSON', '{', "Kiritilgan ma'lumotlar noto'g'ri"],
  ])('explains what is wrong with %s', async (_label, body, message) => {
    const { prisma } = await import('@/lib/server/db')

    const res = await send(body)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(message)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10')
    expect(prisma.passwordResetToken.findFirst).not.toHaveBeenCalled()
  })

  it('refuses a weak password without spending the link', async () => {
    const { validatePassword } = await import('@/lib/server/password-policy')
    const { prisma } = await import('@/lib/server/db')
    vi.mocked(validatePassword).mockReturnValue({ valid: false, error: 'Parol juda oddiy' })

    const res = await send(validBody)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Parol juda oddiy' })
    expect(prisma.passwordResetToken.findFirst).not.toHaveBeenCalled()
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it.each([
    ['the IP, with a known wait', [{ allowed: false, retryAfter: 12 }], '12'],
    ['the IP, with an unknown wait', [{ allowed: false }], '60'],
    ['the link, with a known wait', [{ allowed: true }, { allowed: false, retryAfter: 90 }], '90'],
    ['the link, with an unknown wait', [{ allowed: true }, { allowed: false }], '60'],
  ])('limits guesses by %s', async (_label, results, seconds) => {
    const { checkRateLimit } = await import('@/lib/server/rate-limit')
    const { hashPassword } = await import('@/lib/server/auth')
    const { prisma } = await import('@/lib/server/db')
    vi.mocked(checkRateLimit).mockReset()
    for (const result of results) {
      vi.mocked(checkRateLimit).mockResolvedValueOnce({ remaining: 0, resetAt: new Date(0), ...result })
    }

    const res = await send(validBody)

    expect(res.status).toBe(429)
    expect((await res.json()).error).toBe(`Juda ko'p urinish. ${seconds} soniyadan keyin qayta urinib ko'ring.`)
    expect(vi.mocked(checkRateLimit).mock.calls.map(([id, config]) => [id, config.maxRequests, config.onError])).toEqual(
      [
        ['reset:ip:127.0.0.1', 10, 'deny'],
        ['reset:token:hashed-reset-token', 5, 'deny'],
      ].slice(0, results.length)
    )
    expect(prisma.passwordResetToken.findFirst).not.toHaveBeenCalled()
    expect(hashPassword).not.toHaveBeenCalled()
  })

  it('accepts only an unused link that has not expired', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { hashPassword } = await import('@/lib/server/auth')
    vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue(null)

    const before = Date.now()
    const res = await send(validBody)

    expect((await res.json()).error).toBe("Havola yaroqsiz yoki muddati o'tgan")
    expect(prisma.passwordResetToken.findFirst).toHaveBeenCalledWith({
      where: { tokenHash: 'hashed-reset-token', usedAt: null, expiresAt: { gt: expect.any(Date) } },
    })
    const where = vi.mocked(prisma.passwordResetToken.findFirst).mock.calls[0]?.[0]?.where
    expect((where?.expiresAt as { gt: Date }).gt.getTime()).toBeGreaterThanOrEqual(before)
    expect(hashPassword).not.toHaveBeenCalled()
  })

  it('changes the password once when the same link is sent twice at the same moment', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { invalidateAllUserSessions } = await import('@/lib/server/auth')
    vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue({
      id: 'reset-1',
      userId: 'user-1',
      tokenHash: 'hashed-reset-token',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
    })
    txTokenUpdate.mockResolvedValue({ count: 0 })

    const res = await send(validBody)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Havola yaroqsiz yoki muddati o'tgan")
    expect(txUserUpdate).not.toHaveBeenCalled()
    expect(invalidateAllUserSessions).not.toHaveBeenCalled()
  })

  it('revokes the refresh token of this browser and sends it to login', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { clearRefreshCookie, clearSessionCookie, revokeRefreshTokenValue } = await import('@/lib/server/auth')
    vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue({
      id: 'reset-1',
      userId: 'user-1',
      tokenHash: 'hashed-reset-token',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
    })

    const res = await send(validBody, { cookie: 'rid=old-refresh-token' })

    expect(await res.json()).toEqual({
      ok: true,
      message: 'Parol muvaffaqiyatli yangilandi.',
      redirectTo: '/login?reset=success',
    })
    expect(revokeRefreshTokenValue).toHaveBeenCalledWith('old-refresh-token')
    expect(clearRefreshCookie).toHaveBeenCalledTimes(1)
    expect(clearSessionCookie).toHaveBeenCalledTimes(1)
    expect(txTokenUpdate).toHaveBeenCalledWith({ where: { id: 'reset-1', usedAt: null }, data: { usedAt: expect.any(Date) } })
    // Boshqa ochiq havolalar ham bekor bo'ladi
    expect(txTokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1', id: { not: 'reset-1' } } })
    expect(txUserUpdate.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'user-1' },
      data: { passwordHash: 'hashed-password' },
    })
  })
})
