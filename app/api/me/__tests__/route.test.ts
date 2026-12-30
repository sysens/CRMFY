import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const {
  getAuth,
  hashPassword,
  verifyPassword,
  getDummyPasswordHash,
  invalidateOtherUserSessions,
  deleteDbAuthFallbackCache,
  updateSessionUser,
  validatePassword,
  rateLimit,
  userFindUnique,
  userUpdate,
  txSessionDeleteMany,
  transactionMock,
} = vi.hoisted(() => ({
  getAuth: vi.fn(),
  hashPassword: vi.fn(async () => 'new-hash'),
  verifyPassword: vi.fn(),
  getDummyPasswordHash: vi.fn(async () => '$2a$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234'),
  invalidateOtherUserSessions: vi.fn(async () => undefined),
  deleteDbAuthFallbackCache: vi.fn(),
  updateSessionUser: vi.fn(async () => true),
  validatePassword: vi.fn(() => ({ valid: true })),
  rateLimit: vi.fn(async () => ({ isAllowed: true, remaining: 4, resetAt: new Date(), reset: 900 })),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  txSessionDeleteMany: vi.fn(),
  transactionMock: vi.fn(),
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth,
  sanitizeAuth: vi.fn(),
  clearSessionCookie: vi.fn(),
  hashPassword,
  createResetToken: vi.fn(() => ({ token: 't', tokenHash: 'th', expiresAt: new Date() })),
  verifyPassword,
  getDummyPasswordHash,
  invalidateOtherUserSessions,
  deleteDbAuthFallbackCache,
}))

vi.mock('@/lib/server/auth/redis-session', () => ({ updateSessionUser }))
vi.mock('@/lib/server/csrf', () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock('@/lib/server/password-policy', () => ({ validatePassword }))
vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit,
  resolveRateLimitOnError: vi.fn((strategy: string) => strategy),
}))
vi.mock('@/lib/server/contacts', () => ({ getWorkspacePhoneCountry: vi.fn(async () => 'UZ') }))
vi.mock('@/lib/server/email', () => ({ sendEmail: vi.fn(async () => ({ success: true })) }))
vi.mock('@/lib/server/workspace-settings', () => ({ getWorkspaceSettings: vi.fn(async () => null) }))
vi.mock('@/lib/server/storage', () => ({ normalizePublicFileUrl: vi.fn((value: string | null) => value) }))
vi.mock('@/lib/server/app-url', () => ({ resolveAppUrl: vi.fn(() => 'https://crmfy.test') }))
vi.mock('@/lib/server/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: { findUnique: userFindUnique, update: userUpdate },
    $transaction: transactionMock,
  },
}))

import { GET, PATCH } from '../route'

const AUTH = {
  session: { id: 'current-session', userId: 'user-1', workspaceId: 'ws-1', ipAddress: '127.0.0.1', userAgent: 'test', expiresAt: new Date() },
  user: { id: 'user-1', email: 'user@example.com', name: 'User', avatarUrl: null, isAdmin: false, createdAt: new Date() },
  workspace: null,
  membership: null,
}

function buildPatch(body: unknown, cookie?: string) {
  return new NextRequest('http://localhost:3000/api/me', {
    method: 'PATCH',
    headers: cookie ? { Cookie: cookie } : undefined,
    body: JSON.stringify(body),
  })
}

describe('GET /api/me', () => {
  it('keeps the session cookie when the session lookup fails, clears it only when there is no session', async () => {
    const { clearSessionCookie } = await import('@/lib/server/auth')
    const request = () => new NextRequest('http://localhost:3000/api/me')

    getAuth.mockRejectedValueOnce(new Error("Can't reach database server at `db:5432`"))
    expect((await GET(request())).status).toBe(503)
    expect(clearSessionCookie).not.toHaveBeenCalled()

    getAuth.mockResolvedValueOnce(null)
    expect((await GET(request())).status).toBe(401)
    expect(clearSessionCookie).toHaveBeenCalledOnce()
  })

  it('answers 503 when the session is cached but the database is down', async () => {
    getAuth.mockResolvedValueOnce(AUTH)
    userFindUnique.mockRejectedValueOnce(
      Object.assign(new Error('Server has closed the connection.'), { code: 'P1017', clientVersion: '6.19.3' })
    )

    const response = await GET(new NextRequest('http://localhost:3000/api/me'))

    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ code: 'DATABASE_ERROR' })
  })
})

describe('PATCH /api/me password change', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAuth.mockResolvedValue(AUTH)
    validatePassword.mockReturnValue({ valid: true })
    rateLimit.mockResolvedValue({ isAllowed: true, remaining: 4, resetAt: new Date(), reset: 900 })
    userFindUnique.mockResolvedValue({ passwordHash: '$2a$10$existinghashexistinghashexistinghashexistinghashexist' })
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        user: {
          findUnique: vi.fn(async () => ({ dashboardConfig: null })),
          update: vi.fn(async () => ({
            id: 'user-1',
            email: 'user@example.com',
            name: 'User',
            avatarUrl: null,
            isAdmin: false,
            createdAt: new Date(),
            dashboardConfig: null,
          })),
        },
        session: { deleteMany: txSessionDeleteMany },
      })
    )
  })

  it('requires the current password', async () => {
    const res = await PATCH(buildPatch({ password: 'NewStrongPass!123' }))

    expect(res.status).toBe(400)
    expect(hashPassword).not.toHaveBeenCalled()
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('rejects a wrong current password', async () => {
    verifyPassword.mockResolvedValue(false)

    const res = await PATCH(buildPatch({ password: 'NewStrongPass!123', currentPassword: 'wrong' }))

    expect(res.status).toBe(400)
    expect(verifyPassword).toHaveBeenCalledWith('wrong', expect.any(String))
    expect(hashPassword).not.toHaveBeenCalled()
    expect(invalidateOtherUserSessions).not.toHaveBeenCalled()
  })

  it('applies the shared password policy', async () => {
    validatePassword.mockReturnValue({ valid: false, error: 'Parol juda qisqa' })

    const res = await PATCH(buildPatch({ password: 'short', currentPassword: 'OldPass!123456' }))
    const data = await res.json()

    expect(res.status).toBe(400)
    expect(JSON.stringify(data)).toContain('Parol juda qisqa')
    expect(hashPassword).not.toHaveBeenCalled()
  })

  it('returns 429 when too many password-change attempts were made', async () => {
    rateLimit.mockResolvedValue({ isAllowed: false, remaining: 0, resetAt: new Date(), reset: 300 })

    const res = await PATCH(buildPatch({ password: 'NewStrongPass!123', currentPassword: 'guess' }))

    expect(res.status).toBe(429)
    expect(verifyPassword).not.toHaveBeenCalled()
  })

  it('changes the password and invalidates all other Redis/DB sessions and refresh tokens', async () => {
    verifyPassword.mockResolvedValue(true)

    const res = await PATCH(
      buildPatch({ password: 'NewStrongPass!123', currentPassword: 'OldPass!123456' }, 'rid=current-refresh')
    )

    expect(res.status).toBe(200)
    expect(hashPassword).toHaveBeenCalledWith('NewStrongPass!123')
    expect(txSessionDeleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { not: 'current-session' } },
    })
    expect(invalidateOtherUserSessions).toHaveBeenCalledWith('user-1', 'current-session', {
      keepRefreshToken: 'current-refresh',
    })
  })

  it('does not require the current password for non-password updates', async () => {
    const res = await PATCH(buildPatch({ name: 'New Name' }))

    expect(res.status).toBe(200)
    expect(verifyPassword).not.toHaveBeenCalled()
    expect(invalidateOtherUserSessions).not.toHaveBeenCalled()
    // Aks holda keyingi GET /api/me eski ismni qaytaradi
    expect(deleteDbAuthFallbackCache).toHaveBeenCalledWith('current-session')
  })

  it('saves, clears and validates the Telegram chat ID used by robots', async () => {
    const update = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ ...AUTH.user, dashboardConfig: null }))
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback({ user: { update } }))

    expect((await PATCH(buildPatch({ telegramChatId: ' 123456789 ' }))).status).toBe(200)
    expect((await PATCH(buildPatch({ telegramChatId: null }))).status).toBe(200)
    expect(update.mock.calls.map(([args]) => args.data)).toEqual([{ telegramChatId: '123456789' }, { telegramChatId: null }])

    const invalid = await PATCH(buildPatch({ telegramChatId: '@operator' }))
    expect(invalid.status).toBe(400)
    expect(JSON.stringify(await invalid.json())).toContain('Telegram chat ID')
  })

  it('saves, clears and validates the phone that receives the robot SMS', async () => {
    const update = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ ...AUTH.user, dashboardConfig: null }))
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback({ user: { update } }))

    expect((await PATCH(buildPatch({ phone: '90 123 45 67' }))).status).toBe(200)
    expect((await PATCH(buildPatch({ phone: null }))).status).toBe(200)
    expect(update.mock.calls.map(([args]) => args.data)).toEqual([{ phone: '+998901234567' }, { phone: null }])

    const invalid = await PATCH(buildPatch({ phone: 'abc' }))
    expect(invalid.status).toBe(400)
    expect(JSON.stringify(await invalid.json())).toContain('Telefon raqamini')
  })

  it('rejects an empty name', async () => {
    const res = await PATCH(buildPatch({ name: '   ' }))

    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).toContain('Ismingizni kiriting')
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('reports whether the email change letter was really sent', async () => {
    const { sendEmail } = await import('@/lib/server/email')
    verifyPassword.mockResolvedValue(true)
    userFindUnique.mockImplementation(async ({ where }: { where: { id?: string } }) => (where.id ? { passwordHash: 'hash' } : null))

    const sent = await PATCH(buildPatch({ email: 'new@example.com', currentPassword: 'OldPass!123456' }))
    expect(await sent.json()).toMatchObject({ emailVerificationSent: true, emailVerificationFailed: false })

    vi.mocked(sendEmail).mockResolvedValueOnce({ success: false, error: 'Resend not configured' })
    const failed = await PATCH(buildPatch({ email: 'new@example.com', currentPassword: 'OldPass!123456' }))
    expect(failed.status).toBe(200)
    expect(await failed.json()).toMatchObject({ emailVerificationSent: false, emailVerificationFailed: true })
  })

  it('does not change the login email without the correct current password', async () => {
    const { sendEmail } = await import('@/lib/server/email')
    verifyPassword.mockResolvedValue(false)

    const missing = await PATCH(buildPatch({ email: 'new@example.com' }))
    const wrong = await PATCH(buildPatch({ email: 'new@example.com', currentPassword: 'wrong' }))

    expect([missing.status, wrong.status]).toEqual([400, 400])
    expect(userUpdate).not.toHaveBeenCalled()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('does not start an email change when only the letter case differs', async () => {
    const { sendEmail } = await import('@/lib/server/email')

    const res = await PATCH(buildPatch({ email: 'User@Example.com' }))

    expect(await res.json()).toMatchObject({ emailVerificationSent: false, emailVerificationFailed: false })
    expect(sendEmail).not.toHaveBeenCalled()
  })
})
