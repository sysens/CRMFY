import { type Prisma, type User } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { POST } from '../route'

const txUpdateMany = vi.fn()
const txCreate = vi.fn()

type ForgotTransactionClient = Pick<Prisma.TransactionClient, 'passwordResetToken'>

const forgotTransactionClient: ForgotTransactionClient = {
  passwordResetToken: {
    updateMany: txUpdateMany,
    create: txCreate,
  } as Pick<Prisma.TransactionClient['passwordResetToken'], 'updateMany' | 'create'> as Prisma.TransactionClient['passwordResetToken'],
}

function createMockForgotUser(email: string): User {
  return {
    id: 'user-1',
    email,
    passwordHash: 'hashed-password',
    name: 'Test User',
    avatarUrl: null,
    createdAt: new Date(),
    isAdmin: false,
    pendingEmail: null,
    dashboardConfig: null,
    kanbanSettings: null,
    emailVerificationToken: null,
    emailVerificationExpires: null,
  }
}

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  getIP: vi.fn(() => '127.0.0.1'),
  checkRateLimit: vi.fn(),
  getRateLimitHeaders: vi.fn(() => ({ 'X-RateLimit-Limit': '5', 'X-RateLimit-Remaining': '4' })),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

vi.mock('@/lib/server/auth', () => ({
  createResetToken: vi.fn(() => ({
    token: 'a'.repeat(64),
    tokenHash: 'hash-1',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  })),
}))

vi.mock('@/lib/server/email', () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
}))

vi.mock('@/lib/server/app-url', () => ({
  resolveAppUrl: vi.fn(() => 'http://localhost:3000'),
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

describe('POST /api/auth/forgot', () => {
  const env = process.env as Record<string, string | undefined>
  const originalNodeEnv = env.NODE_ENV
  const originalDevReturnResetToken = env.DEV_RETURN_RESET_TOKEN

  beforeEach(async () => {
    vi.clearAllMocks()

    const { validateCsrfToken } = await import('@/lib/server/csrf')
    const { checkRateLimit, getIP, getRateLimitHeaders } = await import('@/lib/server/rate-limit')
    const { prisma } = await import('@/lib/server/db')

    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: true })
    vi.mocked(getIP).mockReturnValue('127.0.0.1')
    vi.mocked(getRateLimitHeaders).mockReturnValue({ 'X-RateLimit-Limit': '5', 'X-RateLimit-Remaining': '4' })
    vi.mocked(checkRateLimit)
      .mockReset()
      .mockResolvedValueOnce({ allowed: true, remaining: 4, resetAt: new Date(Date.now() + 10000) })
      .mockResolvedValueOnce({ allowed: true, remaining: 2, resetAt: new Date(Date.now() + 10000) })

    vi.mocked(prisma.$transaction).mockImplementation(async <TResult>(
      callback: (tx: Prisma.TransactionClient) => Promise<TResult>
    ) => callback(forgotTransactionClient as Prisma.TransactionClient))

    env.NODE_ENV = originalNodeEnv
    env.DEV_RETURN_RESET_TOKEN = originalDevReturnResetToken
  })

  it('returns 403 when csrf token is invalid', async () => {
    const { validateCsrfToken } = await import('@/lib/server/csrf')
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: false, reason: 'missing_header' })

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(403)
  })

  it('returns 429 when ip limiter blocks request', async () => {
    const { checkRateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(checkRateLimit)
      .mockReset()
      .mockResolvedValueOnce({
        allowed: false,
        remaining: 0,
        retryAfter: 60,
        resetAt: new Date(Date.now() + 60000),
      })

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(429)
  })

  it('returns generic success for unknown email', async () => {
    const { prisma } = await import('@/lib/server/db')
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'unknown@example.com' }),
    })

    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.ok).toBe(true)
    expect(txCreate).not.toHaveBeenCalled()
  })

  it('creates reset token and sends email for existing user', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { sendEmail } = await import('@/lib/server/email')

    vi.mocked(prisma.user.findUnique).mockResolvedValue(createMockForgotUser('test@example.com'))

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
    })

    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.ok).toBe(true)
    expect(txUpdateMany).toHaveBeenCalledOnce()
    expect(txCreate).toHaveBeenCalledOnce()
    expect(sendEmail).toHaveBeenCalledOnce()
  })

  it('does not wait for the email provider before responding (timing floor holds)', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { sendEmail } = await import('@/lib/server/email')

    vi.mocked(prisma.user.findUnique).mockResolvedValue(createMockForgotUser('test@example.com'))
    vi.mocked(sendEmail).mockImplementationOnce(() => new Promise(() => {}))

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
    })

    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.ok).toBe(true)
    expect(sendEmail).toHaveBeenCalledOnce()
  })

  it('still returns the generic response when email dispatch fails', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { sendEmail } = await import('@/lib/server/email')

    vi.mocked(prisma.user.findUnique).mockResolvedValue(createMockForgotUser('test@example.com'))
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error('smtp down'))

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect((await res.json()).ok).toBe(true)
  })

  it('returns reset token only in local development when explicitly enabled', async () => {
    env.NODE_ENV = 'development'
    env.DEV_RETURN_RESET_TOKEN = 'true'

    const { prisma } = await import('@/lib/server/db')
    vi.mocked(prisma.user.findUnique).mockResolvedValue(createMockForgotUser('test@example.com'))

    const req = new NextRequest('http://localhost:3000/api/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
      headers: { host: 'localhost:3000' },
    })

    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.resetToken).toBeDefined()
    expect(data.resetLink).toContain('/reset-password?token=')
  })
})
