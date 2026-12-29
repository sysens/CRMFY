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
})
