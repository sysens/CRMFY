import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getRedisSessionMock,
  updateSessionWorkspaceMock,
  findMembershipMock,
  findFirstMembershipMock,
  validateRefreshTokenMock,
  deleteRefreshTokenMock,
  databaseDown,
} = vi.hoisted(() => {
  process.env.REDIS_SESSIONS_ENABLED = 'true'
  return {
    getRedisSessionMock: vi.fn(),
    updateSessionWorkspaceMock: vi.fn(async () => true),
    findMembershipMock: vi.fn(),
    findFirstMembershipMock: vi.fn(),
    validateRefreshTokenMock: vi.fn(async () => ({ userId: 'user-1', tokenHash: 'hash-1' })),
    deleteRefreshTokenMock: vi.fn(),
    databaseDown: vi.fn(async () => {
      throw new Error("Can't reach database server at `db:5432`")
    }),
  }
})

vi.mock('@/lib/server/auth/redis-session', () => ({
  getRedisSession: getRedisSessionMock,
  updateSessionWorkspace: updateSessionWorkspaceMock,
  deleteRedisSession: vi.fn(),
  needsSessionRotation: vi.fn(() => false),
  validateRefreshToken: validateRefreshTokenMock,
  deleteRefreshToken: deleteRefreshTokenMock,
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    workspaceMember: { findUnique: findMembershipMock, findFirst: findFirstMembershipMock },
    // `select` bilan — Redis'dagi sessiya bazada ham borligini tekshirish
    session: { findUnique: (args: { select?: unknown }) => (args.select ? Promise.resolve({ id: 'sid' }) : databaseDown()) },
    user: { findUnique: databaseDown },
  },
}))

vi.mock('@/lib/server/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// vitest.setup.ts session modulini qisman mock qiladi — bu yerda haqiqiy implementatsiya kerak.
const { deleteDbAuthFallbackCache, getAuth, getAuthBySessionId } = await vi.importActual<typeof import('../session')>('../session')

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

  it('ish maydonisiz sessiya keyin qo\'shilgan a\'zolikni topadi', async () => {
    const withoutWorkspace = (id: string) => {
      const cached = buildCachedSession(id, 'FLAT')
      return { ...cached, session: { ...cached.session, workspaceId: null }, workspace: null, membership: null }
    }

    const orphanId = 'c'.repeat(64)
    getRedisSessionMock.mockResolvedValue(withoutWorkspace(orphanId))
    findFirstMembershipMock.mockResolvedValue(null)
    expect((await getAuthBySessionId(orphanId))?.membership ?? null).toBeNull()
    expect(updateSessionWorkspaceMock).not.toHaveBeenCalled()

    const joinedId = 'd'.repeat(64)
    getRedisSessionMock.mockResolvedValue(withoutWorkspace(joinedId))
    findFirstMembershipMock.mockResolvedValue(buildDbMembership('FLAT'))
    expect((await getAuthBySessionId(joinedId))?.membership?.workspaceId).toBe('ws-1')
    expect(updateSessionWorkspaceMock).toHaveBeenCalledWith(
      joinedId,
      expect.objectContaining({ id: 'ws-1' }),
      expect.objectContaining({ userId: 'user-1' })
    )
  })
})

it("Redis'da yo'q sessiya: kesh tozalangach saqlangan yangi ism darhol qaytadi", async () => {
  const sessionId = 'f'.repeat(64)
  const cached = buildCachedSession(sessionId, 'FLAT')
  const dbSession = (name: string) =>
    ({
      ...cached.session,
      expiresAt: new Date(cached.session.expiresAt),
      user: { ...cached.user, name, createdAt: WORKSPACE_CREATED_AT, memberships: [buildDbMembership('FLAT')] },
    }) as never
  getRedisSessionMock.mockResolvedValue(null)

  databaseDown.mockResolvedValueOnce(dbSession('Eski ism'))
  expect((await getAuthBySessionId(sessionId))?.user.name).toBe('Eski ism')

  databaseDown.mockResolvedValueOnce(dbSession('Yangi ism'))
  deleteDbAuthFallbackCache(sessionId)
  expect((await getAuthBySessionId(sessionId))?.user.name).toBe('Yangi ism')
})

describe('baza uzilishi', () => {
  it.each(['sid=' + 'e'.repeat(64) + '; rid=remember-me', 'rid=remember-me'])(
    "sessiya yo'q deb hisoblanmaydi va \"eslab qolish\" tokeni o'chmaydi (%s)",
    async (cookie) => {
      getRedisSessionMock.mockResolvedValue(null)

      const request = new NextRequest('http://localhost/api/me', { headers: { cookie } })

      await expect(getAuth(request)).rejects.toThrow("Can't reach database server")
      expect(deleteRefreshTokenMock).not.toHaveBeenCalled()
    }
  )
})
