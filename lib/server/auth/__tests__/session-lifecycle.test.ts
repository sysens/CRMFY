import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthContext } from '../session'

const { redisSession, db, logger } = vi.hoisted(() => ({
  redisSession: {
    SESSION_TTL_SECONDS: 3600,
    createRedisSession: vi.fn(),
    getRedisSession: vi.fn(),
    deleteRedisSession: vi.fn(),
    deleteAllUserSessions: vi.fn(),
    deleteAllUserRefreshTokens: vi.fn(),
    deleteOtherUserSessions: vi.fn(),
    deleteOtherUserRefreshTokens: vi.fn(),
    createRefreshTokenRedis: vi.fn(),
    deleteRefreshTokenByRawToken: vi.fn(),
    updateSessionWorkspace: vi.fn(),
  },
  db: {
    session: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
    user: { findUnique: vi.fn() },
    workspaceMember: { findUnique: vi.fn() },
  },
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// vitest.setup.ts session modulini qisman mock qiladi — bu yerda haqiqiy implementatsiya kerak.
vi.unmock('@/lib/server/auth/session')
vi.mock('@/lib/server/auth/redis-session', () => redisSession)
vi.mock('@/lib/server/db', () => ({ prisma: db }))
vi.mock('@/lib/server/redis', () => ({ redis: {} }))
vi.mock('@/lib/server/logger', () => ({ logger }))

const NOW = new Date('2026-01-10T00:00:00.000Z')
const CREATED_AT = new Date('2026-01-01T00:00:00.000Z')
const EXPIRES_AT = new Date('2026-01-10T01:00:00.000Z')

/** Kesh modul ichida turadi, shuning uchun har test yangi nusxa oladi. */
async function loadSession(redisEnabled = true) {
  vi.stubEnv('REDIS_SESSIONS_ENABLED', String(redisEnabled))
  vi.resetModules()
  return import('@/lib/server/auth/session')
}

const user = { id: 'user-1', email: 'member@example.com', name: 'Member', avatarUrl: null, isAdmin: false }
const workspace = { id: 'ws-1', name: 'Acme', hasBranches: true, structureMode: 'FLAT' as const, autoAssignLeads: true }
const membership = {
  workspaceId: 'ws-1',
  userId: 'user-1',
  role: 'custom' as const,
  branchId: 'branch-1',
  departmentId: null,
  orgUnitId: 'unit-1',
  customRoleId: 'role-1',
}
const dbMembership = {
  ...membership,
  customRole: { id: 'role-1', name: 'Sales' },
  workspace: { ...workspace, createdAt: CREATED_AT },
}

function dbSession(id: string, userId = 'user-1') {
  return {
    id,
    userId,
    workspaceId: null,
    ipAddress: null,
    userAgent: null,
    expiresAt: EXPIRES_AT,
    user: { ...user, id: userId, createdAt: CREATED_AT, memberships: [] },
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: NOW })
  redisSession.deleteAllUserSessions.mockResolvedValue(undefined)
  redisSession.deleteAllUserRefreshTokens.mockResolvedValue(undefined)
  db.user.findUnique.mockResolvedValue({ ...user, createdAt: CREATED_AT, memberships: [dbMembership] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('createSession', () => {
  it('replaces the existing sessions and stores the new one in both stores', async () => {
    vi.stubEnv('TRUST_PROXY_HEADERS', 'true')
    const { createSession } = await loadSession()
    const req = new NextRequest('http://localhost/api/auth/login', {
      headers: { 'user-agent': 'Mozilla/5.0', 'x-forwarded-for': '203.0.113.5' },
    })

    const result = await createSession('user-1', 'ws-1', req, { browserSession: true })

    const id = result.session.id
    expect(id).toMatch(/^[a-f0-9]{64}$/)
    expect(result).toEqual({ session: { id, expiresAt: EXPIRES_AT }, ipAddress: '203.0.113.5', userAgent: 'Mozilla/5.0' })
    expect(redisSession.deleteAllUserSessions).toHaveBeenCalledWith('user-1')
    expect(redisSession.deleteAllUserRefreshTokens).toHaveBeenCalledWith('user-1')
    expect(db.session.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { userId: 'user-1' } })
    expect(db.user.findUnique.mock.calls[0][0].include.memberships.where).toEqual({ workspaceId: 'ws-1' })
    expect(db.session.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        id,
        userId: 'user-1',
        workspaceId: 'ws-1',
        expiresAt: EXPIRES_AT,
        ipAddress: '203.0.113.5',
        userAgent: 'Mozilla/5.0',
        createdAt: NOW,
      },
      select: { id: true },
    })
    expect(redisSession.createRedisSession).toHaveBeenCalledExactlyOnceWith(
      'user-1',
      'ws-1',
      { ...user, createdAt: CREATED_AT.toISOString() },
      { ...workspace, createdAt: CREATED_AT.toISOString() },
      { ...membership, customRoleName: 'Sales' },
      '203.0.113.5',
      'Mozilla/5.0',
      { sessionId: id, createdAt: NOW, expiresAt: EXPIRES_AT, browserSession: true }
    )
  })

  it('keeps other sessions when asked to and supports a user without a workspace', async () => {
    const { createSession } = await loadSession()
    db.user.findUnique.mockResolvedValue({ ...user, createdAt: CREATED_AT, memberships: [] })

    const result = await createSession('user-1', null, undefined, { invalidateExisting: false })

    expect(result).toMatchObject({ ipAddress: 'unknown', userAgent: 'unknown' })
    expect(redisSession.deleteAllUserSessions).not.toHaveBeenCalled()
    expect(redisSession.deleteAllUserRefreshTokens).not.toHaveBeenCalled()
    expect(db.session.deleteMany).not.toHaveBeenCalled()
    expect(db.user.findUnique.mock.calls[0][0].include.memberships.where).toBeUndefined()
    expect(redisSession.createRedisSession.mock.calls[0].slice(0, 5)).toEqual([
      'user-1',
      null,
      { ...user, createdAt: CREATED_AT.toISOString() },
      null,
      null,
    ])
  })

  it('hides a reserved role name and stores null for a missing organization unit', async () => {
    const { createSession } = await loadSession()
    db.user.findUnique.mockResolvedValue({
      ...user,
      createdAt: CREATED_AT,
      memberships: [{ ...dbMembership, orgUnitId: undefined, customRole: { id: 'role-1', name: 'Agent' } }],
    })

    await createSession('user-1', 'ws-1')

    expect(redisSession.createRedisSession.mock.calls[0][4]).toEqual({
      ...membership,
      orgUnitId: null,
      customRoleName: null,
    })
  })

  it('refuses an unknown user', async () => {
    const { createSession } = await loadSession()
    db.user.findUnique.mockResolvedValue(null)

    await expect(createSession('user-9', 'ws-1')).rejects.toThrow('User not found')
    expect(db.session.create).not.toHaveBeenCalled()
    expect(redisSession.createRedisSession).not.toHaveBeenCalled()
  })

  it('signs in through the database while Redis is down and then leaves Redis alone', async () => {
    const { createSession } = await loadSession()
    const down = new Error('redis down')
    redisSession.deleteAllUserSessions.mockRejectedValue(down)
    redisSession.deleteAllUserRefreshTokens.mockRejectedValue(down)
    db.session.deleteMany.mockRejectedValue(new Error('lock timeout'))
    redisSession.createRedisSession.mockRejectedValue(down)

    const first = await createSession('user-1', 'ws-1')
    expect(db.session.create.mock.calls[0][0].data.id).toBe(first.session.id)
    // Uchta bekor qilish xatosi va bitta keshga yozish xatosi.
    expect(logger.warn).toHaveBeenCalledTimes(4)

    await createSession('user-1', 'ws-1')
    expect(db.session.create).toHaveBeenCalledTimes(2)
    expect(redisSession.createRedisSession).toHaveBeenCalledTimes(1)
  })
})

describe('refresh token helpers', () => {
  it('binds a new token to the requesting device', async () => {
    const { createRefreshToken } = await loadSession()
    redisSession.createRefreshTokenRedis.mockResolvedValue({ token: 'refresh-token', expiresAt: EXPIRES_AT })
    const req = new NextRequest('http://localhost/api/auth/login', { headers: { 'user-agent': 'Mozilla/5.0' } })

    expect(await createRefreshToken('user-1', req)).toEqual({ token: 'refresh-token', expiresAt: EXPIRES_AT })
    expect(redisSession.createRefreshTokenRedis).toHaveBeenCalledWith('user-1', 'unknown', 'Mozilla/5.0')
  })

  it.each([
    { token: undefined, calls: [] },
    { token: null, calls: [] },
    { token: '', calls: [] },
    { token: 'refresh-token', calls: [['refresh-token']] },
  ])('revokes "$token" only when it is present', async ({ token, calls }) => {
    const { revokeRefreshTokenValue } = await loadSession()

    await revokeRefreshTokenValue(token)

    expect(redisSession.deleteRefreshTokenByRawToken.mock.calls).toEqual(calls)
  })
})

describe('session invalidation', () => {
  it('forgets a deleted session at once, even when Redis fails, and keeps similar ids', async () => {
    const { deleteSession, getAuthBySessionId } = await loadSession(false)
    const context = { ipAddress: 'unknown', userAgent: 'unknown' }
    db.session.findUnique.mockResolvedValue(dbSession('legacy-1'))
    await getAuthBySessionId('legacy-1')
    await getAuthBySessionId('legacy-1', context)
    await getAuthBySessionId('legacy-10')
    redisSession.deleteRedisSession.mockRejectedValue(new Error('redis down'))

    await deleteSession('legacy-1')

    expect(db.session.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { id: 'legacy-1' } })
    db.session.findUnique.mockResolvedValue(null)
    expect(await getAuthBySessionId('legacy-1')).toBeNull()
    expect(await getAuthBySessionId('legacy-1', context)).toBeNull()
    expect((await getAuthBySessionId('legacy-10'))?.user.id).toBe('user-1')
  })

  it('revokes every session and refresh token of a user', async () => {
    const { invalidateAllUserSessions } = await loadSession()

    await invalidateAllUserSessions('user-1')

    expect(redisSession.deleteAllUserSessions).toHaveBeenCalledWith('user-1')
    expect(redisSession.deleteAllUserRefreshTokens).toHaveBeenCalledWith('user-1')
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } })
  })

  it('revokes only the other sessions of the same user', async () => {
    const { getAuthBySessionId, invalidateOtherUserSessions } = await loadSession(false)
    for (const [id, row] of [
      ['current', dbSession('current')],
      ['other', dbSession('other')],
      ['gone', null],
      ['colleague', dbSession('colleague', 'user-2')],
    ] as const) {
      db.session.findUnique.mockResolvedValue(row)
      await getAuthBySessionId(id)
    }

    await invalidateOtherUserSessions('user-1', 'current', { keepRefreshToken: 'refresh-token' })

    expect(redisSession.deleteOtherUserSessions).toHaveBeenCalledWith('user-1', 'current')
    expect(redisSession.deleteOtherUserRefreshTokens).toHaveBeenCalledWith('user-1', 'refresh-token')
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1', id: { not: 'current' } } })

    db.session.findUnique.mockResolvedValue(null)
    expect(await getAuthBySessionId('other')).toBeNull()
    expect((await getAuthBySessionId('current'))?.user.id).toBe('user-1')
    expect((await getAuthBySessionId('colleague'))?.user.id).toBe('user-2')
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('reports a store that could not revoke the other sessions', async () => {
    const { invalidateOtherUserSessions } = await loadSession()
    const down = new Error('redis down')
    redisSession.deleteOtherUserSessions.mockRejectedValue(down)

    await invalidateOtherUserSessions('user-1', 'current')

    expect(redisSession.deleteOtherUserRefreshTokens).toHaveBeenCalledWith('user-1', null)
    expect(logger.error).toHaveBeenCalledExactlyOnceWith({ err: down, userId: 'user-1' }, expect.any(String))
  })
})

describe('switchWorkspace', () => {
  it('refuses a workspace the user does not belong to', async () => {
    const { switchWorkspace } = await loadSession()
    db.workspaceMember.findUnique.mockResolvedValue(null)

    expect(await switchWorkspace('session-1', 'ws-2', 'user-1')).toBe(false)
    expect(db.workspaceMember.findUnique.mock.calls[0][0].where).toEqual({
      workspaceId_userId: { workspaceId: 'ws-2', userId: 'user-1' },
    })
    expect(redisSession.updateSessionWorkspace).not.toHaveBeenCalled()
    expect(db.session.updateMany).not.toHaveBeenCalled()
  })

  it.each([
    { label: 'both stores', redis: async () => true, count: 1, switched: true },
    { label: 'Redis only', redis: async () => true, count: 0, switched: true },
    { label: 'the database only', redis: async () => { throw new Error('redis down') }, count: 1, switched: true },
    { label: 'no store', redis: async () => false, count: 0, switched: false },
  ])('returns $switched when $label accepted the change', async ({ redis, count, switched }) => {
    const { switchWorkspace } = await loadSession()
    db.workspaceMember.findUnique.mockResolvedValue({ ...dbMembership, orgUnitId: undefined, customRole: null })
    redisSession.updateSessionWorkspace.mockImplementation(redis)
    db.session.updateMany.mockResolvedValue({ count })

    expect(await switchWorkspace('session-1', 'ws-1', 'user-1')).toBe(switched)
    expect(redisSession.updateSessionWorkspace).toHaveBeenCalledWith(
      'session-1',
      { ...workspace, createdAt: CREATED_AT.toISOString() },
      { ...membership, orgUnitId: null, customRoleName: null }
    )
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-1', userId: 'user-1' },
      data: { workspaceId: 'ws-1' },
    })
  })
})

describe('sanitizeAuth', () => {
  const auth: AuthContext = {
    session: {
      id: 'session-1',
      userId: 'user-1',
      workspaceId: 'ws-1',
      ipAddress: '203.0.113.5',
      userAgent: 'Mozilla/5.0',
      expiresAt: EXPIRES_AT,
    },
    user: { ...user, createdAt: CREATED_AT },
    workspace: { ...workspace, createdAt: CREATED_AT },
    membership: { ...membership, customRoleName: 'Sales' },
  }

  it.each([
    { role: 'admin' as const, stored: 'Sales', customRoleName: 'Sales', displayRole: 'admin' },
    { role: 'custom' as const, stored: ' Sales ', customRoleName: 'Sales', displayRole: 'Sales' },
    { role: 'custom' as const, stored: 'MEMBER', customRoleName: null, displayRole: undefined },
    { role: 'custom' as const, stored: undefined, customRoleName: null, displayRole: undefined },
  ])('shows $role/"$stored" as $displayRole and never exposes the session', async ({ role, stored, customRoleName, displayRole }) => {
    const { sanitizeAuth } = await loadSession()

    const result = sanitizeAuth({
      ...auth,
      membership: { ...membership, role, orgUnitId: undefined, customRoleName: stored },
    })

    expect(result).toStrictEqual({
      user: { ...user, createdAt: CREATED_AT },
      workspace: { ...workspace, createdAt: CREATED_AT },
      membership: { ...membership, role, orgUnitId: null, customRoleName, displayRole },
    })
  })

  it('keeps an empty workspace and membership empty', async () => {
    const { sanitizeAuth } = await loadSession()

    expect(sanitizeAuth({ ...auth, workspace: null, membership: null })).toStrictEqual({
      user: { ...user, createdAt: CREATED_AT },
      workspace: null,
      membership: null,
    })
  })
})
