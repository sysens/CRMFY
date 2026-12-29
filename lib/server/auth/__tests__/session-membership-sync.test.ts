import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getRedisSessionMock, updateSessionWorkspaceMock, findMembershipMock } = vi.hoisted(() => {
  process.env.REDIS_SESSIONS_ENABLED = 'true'
  return {
    getRedisSessionMock: vi.fn(),
    updateSessionWorkspaceMock: vi.fn(async () => undefined),
    findMembershipMock: vi.fn(),
  }
})

vi.mock('@/lib/server/auth/redis-session', () => ({
  getRedisSession: getRedisSessionMock,
  updateSessionWorkspace: updateSessionWorkspaceMock,
  deleteRedisSession: vi.fn(),
  needsSessionRotation: vi.fn(() => false),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: { workspaceMember: { findUnique: findMembershipMock } },
}))

vi.mock('@/lib/server/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// vitest.setup.ts session modulini qisman mock qiladi — bu yerda haqiqiy implementatsiya kerak.
const { getAuthBySessionId } = await vi.importActual<typeof import('../session')>('../session')

const WORKSPACE_CREATED_AT = new Date('2026-01-01T00:00:00.000Z')

function buildCachedSession(id: string, structureMode: string) {
  return {
    session: {
      id,
      userId: 'user-1',
      workspaceId: 'ws-1',
      ipAddress: '127.0.0.1',
      userAgent: 'test',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      rotatedAt: new Date().toISOString(),
    },
    user: {
      id: 'user-1',
      email: 'member@example.com',
      name: 'Member',
      avatarUrl: null,
      isAdmin: false,
      createdAt: WORKSPACE_CREATED_AT.toISOString(),
    },
    workspace: {
      id: 'ws-1',
      name: 'Acme',
      hasBranches: false,
      structureMode,
      autoAssignLeads: false,
      createdAt: WORKSPACE_CREATED_AT.toISOString(),
    },
    membership: {
      workspaceId: 'ws-1',
      userId: 'user-1',
      role: 'AGENT',
      branchId: null,
      departmentId: null,
      orgUnitId: null,
      customRoleId: null,
      customRoleName: null,
    },
  }
}

function buildDbMembership(structureMode: string) {
  return {
    workspaceId: 'ws-1',
    userId: 'user-1',
    role: 'AGENT',
    branchId: null,
    departmentId: null,
    orgUnitId: null,
    customRoleId: null,
    customRole: null,
    workspace: {
      id: 'ws-1',
      name: 'Acme',
      hasBranches: false,
      structureMode,
      autoAssignLeads: false,
      createdAt: WORKSPACE_CREATED_AT,
    },
  }
}

describe('cached session membership sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('boshqa admin structureMode ni o\'zgartirsa, xodim sessiyasi yangilanadi', async () => {
    const sessionId = 'a'.repeat(64)
    getRedisSessionMock.mockResolvedValue(buildCachedSession(sessionId, 'FLAT'))
    findMembershipMock.mockResolvedValue(buildDbMembership('BRANCH_DEPARTMENT'))

    const auth = await getAuthBySessionId(sessionId)

    expect(auth?.workspace?.structureMode).toBe('BRANCH_DEPARTMENT')
    expect(updateSessionWorkspaceMock).toHaveBeenCalledWith(
      sessionId,
      expect.objectContaining({ structureMode: 'BRANCH_DEPARTMENT' }),
      expect.objectContaining({ userId: 'user-1' })
    )
  })

  it('hech narsa o\'zgarmagan bo\'lsa, Redis ga qayta yozilmaydi', async () => {
    const sessionId = 'b'.repeat(64)
    getRedisSessionMock.mockResolvedValue(buildCachedSession(sessionId, 'FLAT'))
    findMembershipMock.mockResolvedValue(buildDbMembership('FLAT'))

    const auth = await getAuthBySessionId(sessionId)

    expect(auth?.workspace?.structureMode).toBe('FLAT')
    expect(findMembershipMock).toHaveBeenCalledTimes(1)
    expect(updateSessionWorkspaceMock).not.toHaveBeenCalled()
  })
})
