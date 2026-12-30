import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { POST } from '../route'

const VALID_SETUP_TOKEN = '4d40edd39a2dc10e2adbc2ba4ec39181286134cbb9f929299eee0482da091574'

const {
  txOnboardingUpdateMany,
  txOnboardingFindUnique,
  txUserUpdate,
  txSessionDeleteMany,
  txWorkspaceMemberFindFirst,
  txWorkspaceCreate,
  txWorkspaceMemberCreate,
  txWorkspaceMemberCount,
  createSession,
  setSessionCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
  ensureWorkspaceAdminRole,
  transactionMock,
} = vi.hoisted(() => ({
  txOnboardingUpdateMany: vi.fn(),
  txOnboardingFindUnique: vi.fn(),
  txUserUpdate: vi.fn(),
  txSessionDeleteMany: vi.fn(),
  txWorkspaceMemberFindFirst: vi.fn(),
  txWorkspaceCreate: vi.fn(),
  txWorkspaceMemberCreate: vi.fn(),
  txWorkspaceMemberCount: vi.fn(),
  createSession: vi.fn(),
  setSessionCookie: vi.fn(),
  clearRefreshCookie: vi.fn(),
  revokeRefreshTokenValue: vi.fn(),
  ensureWorkspaceAdminRole: vi.fn(),
  transactionMock: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  getIP: vi.fn(() => '127.0.0.1'),
  rateLimit: vi.fn(async () => ({ isAllowed: true, remaining: 9, resetAt: new Date(), reset: 900 })),
  resolveRateLimitOnError: vi.fn((strategy: string) => strategy),
}))

vi.mock('@/lib/server/auth', () => ({
  hashPassword: vi.fn(async () => 'hashed-password'),
  hashToken: vi.fn(() => 'hashed-token'),
  createSession,
  setSessionCookie,
  clearRefreshCookie,
  revokeRefreshTokenValue,
}))

vi.mock('@/lib/server/custom-roles', () => ({
  ensureWorkspaceAdminRole,
}))

vi.mock('@/lib/server/password-policy', () => ({
  validatePassword: vi.fn(() => ({ valid: true })),
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    $transaction: transactionMock,
  },
}))

type SetupTransactionClient = {
  onboardingToken: {
    updateMany: typeof txOnboardingUpdateMany
    findUnique: typeof txOnboardingFindUnique
  }
  user: {
    update: typeof txUserUpdate
  }
  session: {
    deleteMany: typeof txSessionDeleteMany
  }
  workspaceMember: {
    findFirst: typeof txWorkspaceMemberFindFirst
    create: typeof txWorkspaceMemberCreate
    count: typeof txWorkspaceMemberCount
  }
  workspace: {
    create: typeof txWorkspaceCreate
  }
}

type SetupTransactionResult = {
  userId: string
  workspaceId: string
  isInvited: boolean
}

describe('POST /api/auth/setup-password', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    const { validateCsrfToken } = await import('@/lib/server/csrf')
    vi.mocked(validateCsrfToken).mockResolvedValue({ valid: true })
    const { rateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(rateLimit).mockResolvedValue({ isAllowed: true, remaining: 9, resetAt: new Date(), reset: 900 })

    const txClient: SetupTransactionClient = {
      onboardingToken: {
        updateMany: txOnboardingUpdateMany,
        findUnique: txOnboardingFindUnique,
      },
      user: { update: txUserUpdate },
      session: { deleteMany: txSessionDeleteMany },
      workspaceMember: {
        findFirst: txWorkspaceMemberFindFirst,
        create: txWorkspaceMemberCreate,
        count: txWorkspaceMemberCount,
      },
      workspace: { create: txWorkspaceCreate },
    }

    transactionMock.mockImplementation(
      async (
        callback: (tx: SetupTransactionClient) => Promise<SetupTransactionResult>
      ) => callback(txClient)
    )

    txOnboardingUpdateMany.mockResolvedValue({ count: 1 })
    txOnboardingFindUnique.mockResolvedValue({
      id: 'token-1',
      userId: 'user-1',
      user: { id: 'user-1', name: 'Test User' },
    })
    txUserUpdate.mockResolvedValue({})
    txSessionDeleteMany.mockResolvedValue({})
    txWorkspaceMemberFindFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      userId: 'user-1',
    })
    txWorkspaceMemberCount.mockResolvedValue(2)
    ensureWorkspaceAdminRole.mockResolvedValue({ id: 'role-1' })
    createSession.mockResolvedValue({
      session: {
        id: 'session-1',
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      },
    })
  })

  it('returns 400 when token claim fails', async () => {
    txOnboardingUpdateMany.mockResolvedValueOnce({ count: 0 })

    const req = new NextRequest('http://localhost:3000/api/auth/setup-password', {
      method: 'POST',
      body: JSON.stringify({
        token: VALID_SETUP_TOKEN,
        password: 'StrongPass!123',
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
    expect(createSession).not.toHaveBeenCalled()
  })

  it('claims token before creating a session and returns success', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/setup-password', {
      method: 'POST',
      body: JSON.stringify({
        token: VALID_SETUP_TOKEN,
        password: 'StrongPass!123',
      }),
    })

    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.success).toBe(true)
    expect(txOnboardingUpdateMany).toHaveBeenCalledOnce()
    expect(txUserUpdate).toHaveBeenCalledOnce()
    expect(createSession).toHaveBeenCalledWith('user-1', 'workspace-1', req, {
      invalidateExisting: true,
    })
    expect(setSessionCookie).toHaveBeenCalledOnce()
  })

  it('revokes stale refresh cookie after successful setup', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/setup-password', {
      method: 'POST',
      headers: {
        Cookie: 'rid=legacy-refresh-token',
      },
      body: JSON.stringify({
        token: VALID_SETUP_TOKEN,
        password: 'StrongPass!123',
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(revokeRefreshTokenValue).toHaveBeenCalledWith('legacy-refresh-token')
    expect(clearRefreshCookie).toHaveBeenCalledOnce()
  })
  it.each(['missing_header', 'missing_cookie', 'token_mismatch'] as const)(
    'rejects the request when CSRF validation fails (%s)',
    async (reason) => {
      const { validateCsrfToken } = await import('@/lib/server/csrf')
      vi.mocked(validateCsrfToken).mockResolvedValueOnce({ valid: false, reason })

      const req = new NextRequest('http://localhost:3000/api/auth/setup-password', {
        method: 'POST',
        body: JSON.stringify({ token: VALID_SETUP_TOKEN, password: 'StrongPass!123' }),
      })

      const res = await POST(req)
      expect(res.status).toBe(403)
      expect(transactionMock).not.toHaveBeenCalled()
      expect(createSession).not.toHaveBeenCalled()
    }
  )

  it('returns 429 when the IP rate limit is exceeded', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(rateLimit).mockResolvedValueOnce({ isAllowed: false, remaining: 0, resetAt: new Date(), reset: 120 })

    const req = new NextRequest('http://localhost:3000/api/auth/setup-password', {
      method: 'POST',
      body: JSON.stringify({ token: VALID_SETUP_TOKEN, password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('120')
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('creates the session via createSession (random 32-byte id + Redis) and not inside the transaction', async () => {
    const txSessionCreate = vi.fn()
    transactionMock.mockImplementationOnce(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        onboardingToken: { updateMany: txOnboardingUpdateMany, findUnique: txOnboardingFindUnique },
        user: { update: txUserUpdate },
        session: { deleteMany: txSessionDeleteMany, create: txSessionCreate },
        workspaceMember: { findFirst: txWorkspaceMemberFindFirst, create: txWorkspaceMemberCreate, count: txWorkspaceMemberCount },
        workspace: { create: txWorkspaceCreate },
      })
    )

    const req = new NextRequest('http://localhost:3000/api/auth/setup-password', {
      method: 'POST',
      body: JSON.stringify({ token: VALID_SETUP_TOKEN, password: 'StrongPass!123' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(txSessionCreate).not.toHaveBeenCalled()
    expect(createSession).toHaveBeenCalledWith('user-1', 'workspace-1', req, { invalidateExisting: true })
    expect(setSessionCookie).toHaveBeenCalledWith(expect.anything(), 'session-1', expect.any(Date), req)
  })

  const validBody = { token: VALID_SETUP_TOKEN, password: 'StrongPass!123' }
  const send = (body: unknown = validBody) =>
    POST(
      new NextRequest('http://localhost:3000/api/auth/setup-password', {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
      })
    )

  it('spends only an unused invitation that has not expired, and resets only its owner', async () => {
    const { hashPassword, hashToken } = await import('@/lib/server/auth')
    const before = Date.now()

    await send()

    expect(hashToken).toHaveBeenCalledWith(VALID_SETUP_TOKEN)
    expect(hashPassword).toHaveBeenCalledWith('StrongPass!123')
    const claim = txOnboardingUpdateMany.mock.calls[0]?.[0]
    expect(claim).toEqual({
      where: { tokenHash: 'hashed-token', usedAt: null, expiresAt: { gt: expect.any(Date) } },
      data: { usedAt: claim.where.expiresAt.gt },
    })
    expect(claim.data.usedAt.getTime()).toBeGreaterThanOrEqual(before)
    expect(txUserUpdate).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { passwordHash: 'hashed-password' } })
    expect(txSessionDeleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } })
  })

  it('limits attempts to 10 per IP in 15 minutes', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')

    await send()

    expect(rateLimit).toHaveBeenCalledWith({
      key: 'setup-password:127.0.0.1',
      limit: 10,
      windowSeconds: 900,
      onError: 'memory-fallback',
    })
  })

  it.each([
    ['a broken token', { ...validBody, token: 'abc' }, "Kirish uchun havola noto'g'ri yoki yo'q."],
    ['an empty password', { ...validBody, password: '' }, 'Parol majburiy'],
    ['a password over 128 characters', { ...validBody, password: 'a'.repeat(129) }, 'Parol 128 ta belgidan oshmasligi kerak'],
  ])('explains what is wrong with %s', async (_label, body, message) => {
    const res = await send(body)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: message })
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('rejects a body that is not JSON', async () => {
    const res = await send('{')

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Kiritilgan ma'lumotlar noto'g'ri" })
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('refuses a weak password without spending the invitation', async () => {
    const { validatePassword } = await import('@/lib/server/password-policy')
    vi.mocked(validatePassword).mockReturnValueOnce({ valid: false, error: 'Parol juda oddiy' })

    const res = await send()

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Parol juda oddiy' })
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('never tells a blocked visitor to wait 0 seconds', async () => {
    const { rateLimit } = await import('@/lib/server/rate-limit')
    vi.mocked(rateLimit).mockResolvedValueOnce({ isAllowed: false, remaining: 0, resetAt: new Date(), reset: 0 })

    const res = await send()

    expect(res.headers.get('Retry-After')).toBe('1')
    expect(await res.json()).toEqual({
      error: "Juda ko'p urinish. 1 soniyadan keyin qayta urinib ko'ring.",
      retryAfter: 1,
    })
  })

  it.each([
    ['is already used or expired', () => txOnboardingUpdateMany.mockResolvedValue({ count: 0 })],
    ['disappears after the claim', () => txOnboardingFindUnique.mockResolvedValue(null)],
  ])('does not change the password when the invitation %s', async (_label, arrange) => {
    arrange()

    const res = await send()

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Havola yaroqsiz yoki muddati o'tgan" })
    expect(txUserUpdate).not.toHaveBeenCalled()
    expect(createSession).not.toHaveBeenCalled()
  })

  it.each([
    ['joins a team', { workspaceId: 'workspace-1' }, 2, { isInvited: true, requiresWorkspace: false }],
    ['is alone in the workspace', { workspaceId: 'workspace-1' }, 1, { isInvited: false, requiresWorkspace: false }],
    ['has no workspace yet', null, 5, { isInvited: false, requiresWorkspace: true }],
  ])('tells the client that the user %s', async (_label, membership, members, expected) => {
    txWorkspaceMemberFindFirst.mockResolvedValue(membership)
    txWorkspaceMemberCount.mockResolvedValue(members)

    const res = await send()

    expect(await res.json()).toEqual({ success: true, userId: 'user-1', ...expected })
    expect(createSession).toHaveBeenCalledWith('user-1', membership?.workspaceId ?? null, expect.anything(), {
      invalidateExisting: true,
    })
  })

  it.each([new Error('relation secret_table does not exist'), 'connection lost'])(
    'hides the reason of a failed save (%s)',
    async (failure) => {
      transactionMock.mockRejectedValue(failure)

      const res = await send()

      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Parolni o'rnatishda xatolik yuz berdi" })
      expect(createSession).not.toHaveBeenCalled()
      expect(setSessionCookie).not.toHaveBeenCalled()
    }
  )

  it('says that the password is set when only the session could not be created', async () => {
    createSession.mockRejectedValue(new Error('redis down'))

    const res = await send()

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({
      error: "Parol o'rnatildi, lekin sessiya yaratilmadi. Iltimos, tizimga qayta kiring.",
    })
    expect(setSessionCookie).not.toHaveBeenCalled()
  })

  it('signs the user in even if the old refresh token cannot be revoked', async () => {
    revokeRefreshTokenValue.mockRejectedValueOnce(new Error('redis down'))

    const res = await send()

    expect(res.status).toBe(200)
    expect(setSessionCookie).toHaveBeenCalledTimes(1)
    expect(clearRefreshCookie).toHaveBeenCalledTimes(1)
  })
})
