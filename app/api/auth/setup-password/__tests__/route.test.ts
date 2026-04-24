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
})
