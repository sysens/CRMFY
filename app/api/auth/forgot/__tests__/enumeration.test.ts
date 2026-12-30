import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getIP: vi.fn(),
  findUnique: vi.fn(),
  tokenUpdateMany: vi.fn(),
  tokenCreate: vi.fn(),
  sendEmail: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
}))
vi.mock('@/lib/server/rate-limit', () => ({
  getIP: mocks.getIP,
  checkRateLimit: mocks.checkRateLimit,
  getRateLimitHeaders: vi.fn(() => ({ 'X-RateLimit-Limit': '5' })),
  resolveRateLimitOnError: vi.fn((strategy: string) => strategy),
}))
vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: { findUnique: mocks.findUnique },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ passwordResetToken: { updateMany: mocks.tokenUpdateMany, create: mocks.tokenCreate } })
    ),
  },
}))
vi.mock('@/lib/server/auth', () => ({
  createResetToken: vi.fn(() => ({ token: 'test-token', tokenHash: 'test-hash', expiresAt: new Date(3_600_000) })),
}))
vi.mock('@/lib/server/email', () => ({ sendEmail: mocks.sendEmail }))
vi.mock('@/lib/server/app-url', () => ({ resolveAppUrl: vi.fn(() => 'http://localhost:3000') }))
vi.mock('@/lib/server/logger', () => ({ logger: { warn: vi.fn(), error: mocks.loggerError } }))

import { POST } from '../route'

const GENERIC_RESPONSE = {
  ok: true,
  message: "Agar email tizimda mavjud bo'lsa, parolni tiklash bo'yicha ko'rsatma yuborildi.",
}
const user = { id: 'user-1', email: 'user@example.com' }
const allowed = { allowed: true, remaining: 1, resetAt: new Date(0) }
const blocked = { allowed: false, remaining: 0, resetAt: new Date(0) }

function forgotRequest(body: unknown = { email: 'user@example.com' }, host = 'localhost:3000') {
  return new NextRequest('http://localhost:3000/api/auth/forgot', {
    method: 'POST',
    headers: { host },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/** Javob vaqti chegarasi (450-700 ms) soxta soatda o'tkaziladi */
async function send(req: NextRequest) {
  const pending = POST(req)
  await vi.advanceTimersByTimeAsync(700)
  return pending
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  mocks.getIP.mockReturnValue('127.0.0.1')
  mocks.checkRateLimit.mockReset().mockResolvedValue(allowed)
  mocks.findUnique.mockReset().mockResolvedValue(user)
  mocks.sendEmail.mockReset().mockResolvedValue({ success: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('POST /api/auth/forgot input', () => {
  it.each([
    ['broken JSON', '{'],
    ['no email', {}],
    ['an invalid email', { email: 'not-an-email' }],
    ['an email over 254 characters', { email: `${'a'.repeat(243)}@example.com` }],
  ])('rejects %s without a user lookup', async (_label, body) => {
    const res = await send(forgotRequest(body))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Email noto'g'ri kiritildi")
    expect(mocks.checkRateLimit).not.toHaveBeenCalled()
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })

  it('looks the user up by the trimmed lower-case email', async () => {
    await send(forgotRequest({ email: '  User@Example.COM ' }))

    expect(mocks.findUnique.mock.calls[0]?.[0].where).toEqual({ email: 'user@example.com' })
  })
})

describe('POST /api/auth/forgot rate limits', () => {
  it.each([
    [{ ...blocked, retryAfter: 12 }, '12'],
    [blocked, '60'],
  ])('tells a blocked IP how long to wait (%o)', async (result, seconds) => {
    mocks.checkRateLimit.mockResolvedValue(result)

    const res = await send(forgotRequest())

    expect(res.status).toBe(429)
    expect((await res.json()).error).toBe(`Juda ko'p urinish. ${seconds} soniyadan keyin qayta urinib ko'ring.`)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('5')
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })

  it('answers a blocked email exactly like an allowed one, without sending anything', async () => {
    mocks.checkRateLimit.mockResolvedValueOnce(allowed).mockResolvedValueOnce(blocked)

    const res = await send(forgotRequest())

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(GENERIC_RESPONSE)
    expect(mocks.findUnique).not.toHaveBeenCalled()
    expect(mocks.sendEmail).not.toHaveBeenCalled()
  })

  it.each([
    ['the session secret', 'test-session-secret', 'test-session-secret'],
    ['a fixed text when there is no secret', '', 'forgot-password-rate-limit'],
  ])('hides the email in the limiter key with %s', async (_label, env, secret) => {
    vi.stubEnv('SESSION_SECRET', env)

    await send(forgotRequest({ email: 'User@example.com' }))

    const hash = createHash('sha256').update(`user@example.com:${secret}`).digest('hex')
    expect(mocks.checkRateLimit.mock.calls.map(([id]) => id)).toEqual(['forgot:ip:127.0.0.1', `forgot:email:${hash}`])
  })
})

describe('POST /api/auth/forgot response', () => {
  it('is the same for a known and an unknown email', async () => {
    const known = await send(forgotRequest())
    mocks.findUnique.mockResolvedValue(null)
    const unknown = await send(forgotRequest({ email: 'nobody@example.com' }))

    expect([known.status, await known.json()]).toEqual([200, GENERIC_RESPONSE])
    expect([unknown.status, await unknown.json()]).toEqual([200, GENERIC_RESPONSE])
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
  })

  it('cancels older links before it stores the new hash', async () => {
    await send(forgotRequest())

    expect(mocks.tokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', usedAt: null },
      data: { usedAt: expect.any(Date) },
    })
    expect(mocks.tokenCreate).toHaveBeenCalledWith({
      data: { userId: 'user-1', tokenHash: 'test-hash', expiresAt: new Date(3_600_000) },
    })
    expect(mocks.tokenUpdateMany.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.tokenCreate.mock.invocationCallOrder[0] ?? 0
    )
  })

  it('alerts the owner about a refused email but does not show it to the visitor', async () => {
    mocks.sendEmail.mockResolvedValue({ success: false, error: 'SMTP is not configured' })

    const res = await send(forgotRequest())

    expect(await res.json()).toEqual(GENERIC_RESPONSE)
    expect(mocks.loggerError).toHaveBeenCalledWith(
      { reason: 'SMTP is not configured' },
      'Password reset email was not sent'
    )
  })

  it.each([
    ['production', 'true', '127.0.0.1', 'localhost:3000'],
    ['development', 'false', '127.0.0.1', 'localhost:3000'],
    ['development', 'true', '203.0.113.7', 'localhost:3000'],
    ['development', 'true', '127.0.0.1', 'crm.example.com'],
  ])('never returns the token with NODE_ENV=%s, flag=%s, ip=%s, host=%s', async (nodeEnv, flag, ip, host) => {
    vi.stubEnv('NODE_ENV', nodeEnv)
    vi.stubEnv('DEV_RETURN_RESET_TOKEN', flag)
    mocks.getIP.mockReturnValue(ip)

    const res = await send(forgotRequest(undefined, host))

    expect(await res.json()).toEqual(GENERIC_RESPONSE)
  })

  it.each([
    ['::1', 'localhost:3000'],
    ['::ffff:127.0.0.1', '127.0.0.1:3000'],
  ])('returns the token to a local developer (ip=%s, host=%s)', async (ip, host) => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('DEV_RETURN_RESET_TOKEN', 'true')
    mocks.getIP.mockReturnValue(ip)

    const known = await send(forgotRequest(undefined, host))
    expect(await known.json()).toEqual({
      ...GENERIC_RESPONSE,
      resetToken: 'test-token',
      resetLink: 'http://localhost:3000/reset-password?token=test-token',
    })

    mocks.findUnique.mockResolvedValue(null)
    const unknown = await send(forgotRequest(undefined, host))
    expect(await unknown.json()).toEqual(GENERIC_RESPONSE)
  })
})

describe('POST /api/auth/forgot timing floor', () => {
  function track(promise: Promise<unknown>) {
    const state = { settled: false }
    const settle = () => {
      state.settled = true
    }
    promise.then(settle, settle)
    return state
  }

  it.each([
    [0, 450],
    [0.5, 575],
  ])('holds a fast answer back (random=%d) for %i ms', async (random, floor) => {
    vi.spyOn(Math, 'random').mockReturnValue(random)
    mocks.findUnique.mockResolvedValue(null)

    const response = track(POST(forgotRequest()))
    await vi.advanceTimersByTimeAsync(floor - 1)
    expect(response.settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(response.settled).toBe(true)
  })

  it('adds nothing to an answer that is already slow', async () => {
    mocks.findUnique.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(null), 900)))

    const response = track(POST(forgotRequest()))
    await vi.advanceTimersByTimeAsync(899)
    expect(response.settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(response.settled).toBe(true)
  })

  it('also holds a database failure back', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    mocks.findUnique.mockRejectedValue(new Error('db down'))

    const pending = POST(forgotRequest())
    const response = track(pending)
    await vi.advanceTimersByTimeAsync(449)
    expect(response.settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await expect(pending).rejects.toThrow('db down')
  })
})
