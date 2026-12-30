import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { redisSession, db, cookieStore, cookiesMock, logger } = vi.hoisted(() => ({
  redisSession: {
    SESSION_TTL_SECONDS: 3600,
    createRedisSession: vi.fn(),
    getRedisSession: vi.fn(),
    deleteRedisSession: vi.fn(),
    validateRefreshToken: vi.fn(),
    deleteRefreshToken: vi.fn(),
    updateSessionWorkspace: vi.fn(),
    needsSessionRotation: vi.fn(),
    rotateSession: vi.fn(),
    deleteAllUserSessions: vi.fn(),
    deleteAllUserRefreshTokens: vi.fn(),
  },
  db: {
    session: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    user: { findUnique: vi.fn() },
    workspaceMember: { findUnique: vi.fn(), findFirst: vi.fn() },
  },
  cookieStore: { get: vi.fn(), set: vi.fn() },
  cookiesMock: vi.fn(),
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// vitest.setup.ts session modulini qisman mock qiladi — bu yerda haqiqiy implementatsiya kerak.
vi.unmock('@/lib/server/auth/session')
vi.mock('@/lib/server/auth/redis-session', () => redisSession)
vi.mock('@/lib/server/db', () => ({ prisma: db }))
vi.mock('@/lib/server/redis', () => ({ redis: {} }))
vi.mock('@/lib/server/logger', () => ({ logger }))
vi.mock('next/headers', () => ({ cookies: cookiesMock }))

const NOW = new Date('2026-01-10T00:00:00.000Z')
const CREATED_AT = new Date('2026-01-01T00:00:00.000Z')
const EXPIRES_AT = new Date('2026-01-10T01:00:00.000Z')
const SID = 'a'.repeat(64)
const LIVE_SID = 'b'.repeat(64)
const BROWSER = { 'user-agent': 'Mozilla/5.0', 'x-forwarded-for': '203.0.113.5' }
const ATTACKER = { 'user-agent': 'curl/8.0', 'x-forwarded-for': '198.51.100.9' }
const CONNECTION_ERROR = new Error("Can't reach database server at `db:5432`")

/** Muhit o'zgaruvchilari modul yuklanganda o'qiladi, kesh ham modulda turadi — har test yangi nusxa oladi. */
async function loadSession(env: Record<string, string | undefined> = {}) {
  for (const [name, value] of Object.entries({ REDIS_SESSIONS_ENABLED: 'true', ...env })) vi.stubEnv(name, value)
  vi.resetModules()
  return import('@/lib/server/auth/session')
}

function request(cookies: Record<string, string>, headers: Record<string, string> = BROWSER) {
  const cookie = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ')
  return new NextRequest('http://localhost/api/me', { headers: { ...headers, cookie } })
}

const user = { id: 'user-1', email: 'member@example.com', name: 'Member', avatarUrl: null, isAdmin: false }
const workspace = { id: 'ws-1', name: 'Acme', hasBranches: true, structureMode: 'FLAT', autoAssignLeads: true }
const membership = {
  workspaceId: 'ws-1',
  userId: 'user-1',
  role: 'custom',
  branchId: 'branch-1',
  departmentId: 'department-1',
  orgUnitId: 'unit-1',
  customRoleId: 'role-1',
}

function dbMembership(overrides: Record<string, unknown> = {}, workspaceOverrides: Record<string, unknown> = {}) {
  return {
    ...membership,
    customRole: { id: 'role-1', name: 'Sales' },
    workspace: { ...workspace, createdAt: CREATED_AT, ...workspaceOverrides },
    ...overrides,
  }
}

function dbUser(memberships: unknown[] = [dbMembership()]) {
  return { ...user, createdAt: CREATED_AT, memberships }
}

function dbSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SID,
    userId: 'user-1',
    workspaceId: 'ws-1',
    ipAddress: '203.0.113.5',
    userAgent: 'Mozilla/5.0',
    expiresAt: EXPIRES_AT,
    user: dbUser(),
    ...overrides,
  }
}

function cachedSession(id = SID, session: Record<string, unknown> = {}) {
  return {
    session: {
      id,
      userId: 'user-1',
      workspaceId: 'ws-1',
      ipAddress: '203.0.113.5',
      userAgent: 'Mozilla/5.0',
      createdAt: CREATED_AT.toISOString(),
      expiresAt: EXPIRES_AT.toISOString(),
      rotatedAt: CREATED_AT.toISOString(),
      ...session,
    },
    user: { ...user, name: 'Cached Member', createdAt: CREATED_AT.toISOString() },
    workspace: { ...workspace, createdAt: CREATED_AT.toISOString() },
    membership: { ...membership, customRoleName: 'Sales' },
  }
}

const expectedAuth = {
  session: {
    id: SID,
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

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: NOW })
  vi.stubEnv('TRUST_PROXY_HEADERS', 'true')
  cookiesMock.mockResolvedValue(cookieStore)
  db.session.findUnique.mockResolvedValue(dbSession())
  db.workspaceMember.findUnique.mockResolvedValue(dbMembership())
  redisSession.getRedisSession.mockResolvedValue(cachedSession())
  redisSession.updateSessionWorkspace.mockResolvedValue(true)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('session store selection', () => {
  it.each([
    { REDIS_SESSIONS_ENABLED: 'false', NODE_ENV: 'production', ENABLE_DEV_REDIS_SESSIONS: 'true', name: 'Member' },
    { REDIS_SESSIONS_ENABLED: 'true', NODE_ENV: 'development', ENABLE_DEV_REDIS_SESSIONS: undefined, name: 'Cached Member' },
    { REDIS_SESSIONS_ENABLED: undefined, NODE_ENV: 'production', ENABLE_DEV_REDIS_SESSIONS: undefined, name: 'Cached Member' },
    { REDIS_SESSIONS_ENABLED: undefined, NODE_ENV: 'development', ENABLE_DEV_REDIS_SESSIONS: undefined, name: 'Member' },
    { REDIS_SESSIONS_ENABLED: undefined, NODE_ENV: 'development', ENABLE_DEV_REDIS_SESSIONS: 'true', name: 'Cached Member' },
  ])(
    'reads "$name" when enabled=$REDIS_SESSIONS_ENABLED, env=$NODE_ENV, dev flag=$ENABLE_DEV_REDIS_SESSIONS',
    async ({ name, ...env }) => {
      const { getAuthBySessionId } = await loadSession(env)

      expect((await getAuthBySessionId(SID))?.user.name).toBe(name)
    }
  )

  it.each([
    { env: { NODE_ENV: 'production' }, timeoutMs: 2000, backoffMs: 1000 },
    { env: { NODE_ENV: 'development' }, timeoutMs: 300, backoffMs: 5000 },
    {
      env: { REDIS_SESSION_OP_TIMEOUT_MS: '50', REDIS_SESSION_FAILURE_BACKOFF_MS: '700' },
      timeoutMs: 50,
      backoffMs: 700,
    },
  ])('gives up on a hanging Redis after $timeoutMs ms and retries it after $backoffMs ms', async ({ env, timeoutMs, backoffMs }) => {
    const { getAuthBySessionId } = await loadSession(env)
    redisSession.getRedisSession.mockReturnValueOnce(new Promise(() => {}))

    const pending = getAuthBySessionId(SID)
    await vi.advanceTimersByTimeAsync(timeoutMs - 1)
    expect(db.session.findUnique).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect((await pending)?.user.name).toBe('Member')

    vi.advanceTimersByTime(backoffMs - 1)
    expect((await getAuthBySessionId(SID))?.user.name).toBe('Member')
    expect(redisSession.getRedisSession).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    expect((await getAuthBySessionId(SID))?.user.name).toBe('Cached Member')
  })
})

describe('getSession', () => {
  it('returns null without any lookup when there is no session cookie', async () => {
    const { getSession } = await loadSession()
    cookieStore.get.mockReturnValue(undefined)

    expect(await getSession()).toBeNull()
    expect(cookieStore.get).toHaveBeenCalledWith('sid')
    expect(redisSession.getRedisSession).not.toHaveBeenCalled()
    expect(db.session.findUnique).not.toHaveBeenCalled()
  })

  it.each([
    { label: 'a Redis hit', sid: SID, redis: async () => cachedSession(), name: 'Cached Member' },
    { label: 'a Redis miss', sid: SID, redis: async () => null, name: 'Member' },
    { label: 'a Redis error', sid: SID, redis: async () => { throw new Error('redis down') }, name: 'Member' },
    { label: 'a legacy non-hex id', sid: 'legacy-id', redis: async () => cachedSession(), name: 'Member' },
  ])('returns only the public user fields on $label', async ({ sid, redis, name }) => {
    const { getSession } = await loadSession()
    cookieStore.get.mockReturnValue({ value: sid })
    redisSession.getRedisSession.mockImplementation(redis)

    expect(await getSession()).toEqual({ ...user, name })
  })

  it('returns null when neither store knows the session', async () => {
    const { getSession } = await loadSession()
    cookieStore.get.mockReturnValue({ value: SID })
    redisSession.getRedisSession.mockResolvedValue(null)
    db.session.findUnique.mockResolvedValue(null)

    expect(await getSession()).toBeNull()
  })
})

describe('database session lookup', () => {
  const load = () => loadSession({ REDIS_SESSIONS_ENABLED: 'false' })

  it('maps the row to the auth context', async () => {
    const { getAuthBySessionId } = await load()

    expect(await getAuthBySessionId(SID)).toEqual(expectedAuth)
  })

  it.each([
    { label: 'expired', row: dbSession({ expiresAt: new Date(NOW.getTime() - 1) }) },
    { label: 'pointing at a workspace the user left', row: dbSession({ workspaceId: 'ws-2' }) },
  ])('deletes and rejects a session that is $label', async ({ row }) => {
    const { getAuthBySessionId } = await load()
    db.session.findUnique.mockResolvedValue(row)

    expect(await getAuthBySessionId(SID)).toBeNull()
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { id: SID } })
  })

  it('uses the first membership when the session has no workspace', async () => {
    const { getAuthBySessionId } = await load()
    const second = dbMembership({ workspaceId: 'ws-2' }, { id: 'ws-2' })
    db.session.findUnique.mockResolvedValue(dbSession({ workspaceId: null, user: dbUser([dbMembership(), second]) }))

    const auth = await getAuthBySessionId(SID)

    expect(auth?.session.workspaceId).toBeNull()
    expect(auth?.workspace?.id).toBe('ws-1')
    expect(auth?.membership?.workspaceId).toBe('ws-1')
  })

  it('keeps a user without memberships signed in', async () => {
    const { getAuthBySessionId } = await load()
    db.session.findUnique.mockResolvedValue(
      dbSession({ workspaceId: null, ipAddress: null, userAgent: null, user: dbUser([]) })
    )

    expect(await getAuthBySessionId(SID)).toEqual({
      ...expectedAuth,
      session: { ...expectedAuth.session, workspaceId: null, ipAddress: 'unknown', userAgent: 'unknown' },
      workspace: null,
      membership: null,
    })
  })

  it.each([
    { stored: { id: 'role-1', name: '  Sales lead ' }, shown: 'Sales lead' },
    { stored: { id: 'role-1', name: 'Manager' }, shown: null },
    { stored: { id: 'role-1', name: '   ' }, shown: null },
    { stored: null, shown: null },
  ])('normalizes the custom role $stored.name to $shown', async ({ stored, shown }) => {
    const { getAuthBySessionId } = await load()
    const row = dbMembership({ customRole: stored, customRoleId: undefined, orgUnitId: undefined })
    db.session.findUnique.mockResolvedValue(dbSession({ user: dbUser([row]) }))

    expect((await getAuthBySessionId(SID))?.membership).toEqual({
      ...expectedAuth.membership,
      customRoleId: null,
      orgUnitId: null,
      customRoleName: shown,
    })
  })

  it.each([
    { error: CONNECTION_ERROR, logged: 1 },
    { error: new Error('DATABASE_URL is required'), logged: 1 },
    { error: new Error('Unknown column'), logged: 0 },
    { error: 'plain string', logged: 0 },
  ])('rethrows "$error" instead of reporting a missing session', async ({ error, logged }) => {
    const { getAuthBySessionId } = await load()
    db.session.findUnique.mockRejectedValue(error)

    await expect(getAuthBySessionId(SID)).rejects.toBe(error)
    expect(logger.error).toHaveBeenCalledTimes(logged)
  })

  it('shares one query between parallel requests', async () => {
    const { getAuthBySessionId } = await load()

    const [first, second] = await Promise.all([getAuthBySessionId(SID), getAuthBySessionId(SID)])

    expect(first).toEqual(expectedAuth)
    expect(second).toBe(first)
    expect(db.session.findUnique).toHaveBeenCalledTimes(1)
  })

  it.each([
    { env: { NODE_ENV: 'production' }, ttlMs: 1000 },
    { env: { NODE_ENV: 'development' }, ttlMs: 250 },
    { env: { DB_AUTH_FALLBACK_CACHE_TTL_MS: '40' }, ttlMs: 40 },
  ])('reuses the result for $ttlMs ms only', async ({ env, ttlMs }) => {
    const { getAuthBySessionId } = await loadSession({ REDIS_SESSIONS_ENABLED: 'false', ...env })
    await getAuthBySessionId(SID)

    vi.advanceTimersByTime(ttlMs - 1)
    await getAuthBySessionId(SID)
    expect(db.session.findUnique).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    db.session.findUnique.mockResolvedValue(null)
    expect(await getAuthBySessionId(SID)).toBeNull()
  })

  it('does not let a stolen id reuse the result cached for the owner', async () => {
    const { getAuthBySessionId } = await load()
    const owner = { ipAddress: '203.0.113.5', userAgent: 'Mozilla/5.0' }
    const attacker = { ipAddress: '198.51.100.9', userAgent: 'curl/8.0' }

    expect(await getAuthBySessionId(SID, owner)).toEqual(expectedAuth)
    expect(await getAuthBySessionId(SID, attacker)).toBeNull()
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { id: SID } })
  })

  it('drops the oldest cached results once more than 1000 are stored', async () => {
    const { getAuthBySessionId } = await load()
    for (let index = 0; index <= 1000; index += 1) await getAuthBySessionId(`legacy-${index}`)
    db.session.findUnique.mockClear()

    await getAuthBySessionId('legacy-1000')
    await getAuthBySessionId('legacy-101')
    expect(db.session.findUnique).not.toHaveBeenCalled()

    await getAuthBySessionId('legacy-100')
    expect(db.session.findUnique).toHaveBeenCalledTimes(1)
  })
})

describe('cached membership sync', () => {
  const freshWorkspace = { ...workspace, createdAt: CREATED_AT.toISOString() }
  const freshMembership = { ...membership, customRoleName: 'Sales' }

  it.each([
    { field: 'workspace name', row: dbMembership({}, { name: 'New name' }), ws: { name: 'New name' }, member: {} },
    { field: 'hasBranches', row: dbMembership({}, { hasBranches: false }), ws: { hasBranches: false }, member: {} },
    { field: 'structureMode', row: dbMembership({}, { structureMode: 'BRANCH_DEPARTMENT' }), ws: { structureMode: 'BRANCH_DEPARTMENT' }, member: {} },
    { field: 'autoAssignLeads', row: dbMembership({}, { autoAssignLeads: null }), ws: { autoAssignLeads: false }, member: {} },
    { field: 'role', row: dbMembership({ role: 'admin' }), ws: {}, member: { role: 'admin' } },
    { field: 'branch', row: dbMembership({ branchId: null }), ws: {}, member: { branchId: null } },
    { field: 'department', row: dbMembership({ departmentId: null }), ws: {}, member: { departmentId: null } },
    { field: 'org unit', row: dbMembership({ orgUnitId: undefined }), ws: {}, member: { orgUnitId: null } },
    { field: 'custom role', row: dbMembership({ customRoleId: null }), ws: {}, member: { customRoleId: null } },
    { field: 'custom role name', row: dbMembership({ customRole: null }), ws: {}, member: { customRoleName: null } },
  ])('applies a changed $field to the current request and the cache', async ({ row, ws, member }) => {
    const { getAuthBySessionId } = await loadSession()
    db.workspaceMember.findUnique.mockResolvedValue(row)

    const auth = await getAuthBySessionId(SID)

    expect(auth?.workspace).toEqual({ ...expectedAuth.workspace, ...ws })
    expect(auth?.membership).toEqual({ ...expectedAuth.membership, ...member })
    expect(redisSession.updateSessionWorkspace).toHaveBeenCalledExactlyOnceWith(
      SID,
      { ...freshWorkspace, ...ws },
      { ...freshMembership, ...member }
    )
  })

  it.each([
    { label: 'reports no write', write: async () => false },
    { label: 'fails', write: async () => { throw new Error('redis down') } },
  ])('uses the new role at once and asks the database again while the cache update $label', async ({ write }) => {
    const { getAuthBySessionId } = await loadSession({ NODE_ENV: 'production' })
    db.workspaceMember.findUnique.mockResolvedValue(dbMembership({ role: 'admin' }))
    redisSession.updateSessionWorkspace.mockImplementation(write)

    expect((await getAuthBySessionId(SID))?.membership?.role).toBe('admin')
    expect((await getAuthBySessionId(SID))?.membership?.role).toBe('admin')
    expect(db.workspaceMember.findUnique).toHaveBeenCalledTimes(2)
  })

  it('ends a session that is still cached but no longer in the database', async () => {
    const { getAuthBySessionId } = await loadSession()
    db.session.findUnique.mockResolvedValue(null)

    expect(await getAuthBySessionId(SID)).toBeNull()
    expect(redisSession.deleteRedisSession).toHaveBeenCalledWith(SID)
  })

  it('rechecks the database right after a revocation that Redis did not carry out', async () => {
    const { getAuthBySessionId, invalidateAllUserSessions } = await loadSession({ NODE_ENV: 'production' })
    expect((await getAuthBySessionId(SID))?.user.id).toBe('user-1')
    const down = new Error('redis down')
    redisSession.deleteAllUserSessions.mockRejectedValue(down)

    await invalidateAllUserSessions('user-1')
    db.session.findUnique.mockResolvedValue(null)

    expect(logger.error).toHaveBeenCalledExactlyOnceWith({ err: down, userId: 'user-1' }, expect.any(String))
    expect(await getAuthBySessionId(SID)).toBeNull()
  })

  it('does not rewrite an old cache record whose optional fields are simply missing', async () => {
    const { getAuthBySessionId } = await loadSession()
    const cached = cachedSession()
    redisSession.getRedisSession.mockResolvedValue({
      ...cached,
      workspace: { ...cached.workspace, autoAssignLeads: undefined },
      membership: { workspaceId: 'ws-1', userId: 'user-1', role: 'custom' },
    })
    db.workspaceMember.findUnique.mockResolvedValue(
      dbMembership(
        { branchId: null, departmentId: null, orgUnitId: null, customRoleId: null, customRole: null },
        { autoAssignLeads: false }
      )
    )

    expect((await getAuthBySessionId(SID))?.membership?.role).toBe('custom')
    expect(redisSession.updateSessionWorkspace).not.toHaveBeenCalled()
  })

  it('ends the session of a removed member', async () => {
    const { getAuth, getAuthBySessionId } = await loadSession()
    db.workspaceMember.findUnique.mockResolvedValue(null)

    expect(await getAuthBySessionId(SID)).toBeNull()
    expect(await getAuth(request({ sid: SID }))).toBeNull()
    expect(redisSession.deleteRedisSession).toHaveBeenCalledWith(SID)
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { id: SID } })
  })

  it('checks the membership once for parallel requests', async () => {
    const { getAuthBySessionId } = await loadSession()

    await Promise.all([getAuthBySessionId(SID), getAuthBySessionId(SID)])

    expect(db.workspaceMember.findUnique).toHaveBeenCalledTimes(1)
  })

  it.each([
    { env: { NODE_ENV: 'production' }, ttlMs: 60_000 },
    { env: { NODE_ENV: 'development' }, ttlMs: 5000 },
    { env: { SESSION_MEMBERSHIP_SYNC_TTL_MS: '90' }, ttlMs: 90 },
  ])('checks the membership again after $ttlMs ms', async ({ env, ttlMs }) => {
    const { getAuthBySessionId } = await loadSession(env)
    await getAuthBySessionId(SID)

    vi.advanceTimersByTime(ttlMs - 1)
    await getAuthBySessionId(SID)
    expect(db.workspaceMember.findUnique).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    await getAuthBySessionId(SID)
    expect(db.workspaceMember.findUnique).toHaveBeenCalledTimes(2)
  })

  it('keeps the cached session while the database is down and retries within 10 seconds', async () => {
    const { getAuthBySessionId } = await loadSession({ NODE_ENV: 'production' })
    db.workspaceMember.findUnique.mockRejectedValue(CONNECTION_ERROR)

    expect((await getAuthBySessionId(SID))?.membership).toEqual(expectedAuth.membership)

    vi.advanceTimersByTime(9999)
    await getAuthBySessionId(SID)
    expect(db.workspaceMember.findUnique).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    await getAuthBySessionId(SID)
    expect(db.workspaceMember.findUnique).toHaveBeenCalledTimes(2)
  })
})

describe('stolen session cookie', () => {
  it.each([
    { label: 'the current id', cookie: LIVE_SID, revoked: [LIVE_SID] },
    { label: 'a rotated id', cookie: SID, revoked: [LIVE_SID, SID] },
  ])('revokes the session when $label is used from another device', async ({ cookie, revoked }) => {
    for (const entry of ['getAuth', 'getAuthBySessionId'] as const) {
      const { getAuth, getAuthBySessionId } = await loadSession()
      redisSession.getRedisSession.mockResolvedValue(cachedSession(LIVE_SID))
      redisSession.deleteRedisSession.mockClear()

      const auth =
        entry === 'getAuth'
          ? await getAuth(request({ sid: cookie, rid: 'refresh-token' }, ATTACKER))
          : await getAuthBySessionId(cookie, { ipAddress: '198.51.100.9', userAgent: 'curl/8.0' })

      expect(auth).toBeNull()
      expect(redisSession.deleteRedisSession.mock.calls).toEqual(revoked.map((id) => [id]))
    }
    expect(redisSession.validateRefreshToken).not.toHaveBeenCalled()
    expect(cookieStore.set).not.toHaveBeenCalled()
  })

  it('accepts a matching device', async () => {
    const { getAuthBySessionId } = await loadSession()

    const auth = await getAuthBySessionId(SID, { ipAddress: '203.0.113.5', userAgent: 'Mozilla/5.0' })

    expect(auth?.session.id).toBe(SID)
    expect(redisSession.deleteRedisSession).not.toHaveBeenCalled()
  })
})

describe('getAuth with a session cookie', () => {
  const strictCookie = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' }

  beforeEach(() => {
    vi.stubEnv('AUTH_COOKIE_SECURE', 'true')
  })

  it('returns the cached session and leaves the cookie alone', async () => {
    const { getAuth } = await loadSession()

    const auth = await getAuth(request({ sid: SID }))

    expect(auth).toEqual({ ...expectedAuth, user: { ...expectedAuth.user, name: 'Cached Member' } })
    expect(cookieStore.set).not.toHaveBeenCalled()
    expect(redisSession.rotateSession).not.toHaveBeenCalled()
  })

  it.each([
    { label: 'remembered', browserSession: undefined, expires: EXPIRES_AT },
    { label: 'browser-only', browserSession: true, expires: undefined },
  ])('moves a $label session from a rotated id to the live id', async ({ browserSession, expires }) => {
    const { getAuth } = await loadSession()
    redisSession.getRedisSession.mockResolvedValue(cachedSession(LIVE_SID, { browserSession }))
    redisSession.needsSessionRotation.mockReturnValue(true)

    expect((await getAuth(request({ sid: SID })))?.session.id).toBe(LIVE_SID)
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith('sid', LIVE_SID, { ...strictCookie, expires })
    expect(redisSession.rotateSession).not.toHaveBeenCalled()
  })

  it('rotates an old session and sends the new id', async () => {
    const { getAuth } = await loadSession()
    redisSession.needsSessionRotation.mockReturnValue(true)
    redisSession.rotateSession.mockResolvedValue({ newSessionId: LIVE_SID, session: cachedSession(LIVE_SID) })

    expect((await getAuth(request({ sid: SID })))?.session.id).toBe(LIVE_SID)
    expect(redisSession.rotateSession).toHaveBeenCalledWith(SID)
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith('sid', LIVE_SID, { ...strictCookie, expires: EXPIRES_AT })
  })

  it('keeps the current id when another request is rotating it', async () => {
    const { getAuth } = await loadSession()
    redisSession.needsSessionRotation.mockReturnValue(true)
    redisSession.rotateSession.mockResolvedValue(null)

    expect((await getAuth(request({ sid: SID })))?.session.id).toBe(SID)
    expect(cookieStore.set).not.toHaveBeenCalled()
  })

  it.each([
    { label: 'refreshing a rotated id', cached: cachedSession(LIVE_SID) },
    { label: 'rotating', cached: cachedSession(SID) },
  ])('stays signed in when cookies are read-only while $label', async ({ cached }) => {
    const { getAuth } = await loadSession()
    redisSession.getRedisSession.mockResolvedValue(cached)
    redisSession.needsSessionRotation.mockReturnValue(true)
    redisSession.rotateSession.mockResolvedValue({ newSessionId: LIVE_SID, session: cachedSession(LIVE_SID) })
    cookiesMock.mockRejectedValue(new Error('Cookies are read-only'))

    expect((await getAuth(request({ sid: SID })))?.session.id).toBe(LIVE_SID)
    expect(logger.warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    { label: 'misses', redis: async () => null },
    { label: 'fails', redis: async () => { throw new Error('redis down') } },
  ])('falls back to the database when Redis $label', async ({ redis }) => {
    const { getAuth } = await loadSession()
    redisSession.getRedisSession.mockImplementation(redis)

    expect(await getAuth(request({ sid: SID }))).toEqual(expectedAuth)
  })
})

describe('getAuth with a refresh token', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_COOKIE_SECURE', 'false')
    db.session.findUnique.mockResolvedValue(null)
    db.user.findUnique.mockResolvedValue(dbUser())
    redisSession.validateRefreshToken.mockResolvedValue({ userId: 'user-1', tokenHash: 'hash-1' })
  })

  it.each([
    { label: 'no cookies at all', cookies: {} as Record<string, string> },
    { label: 'only an unknown session', cookies: { sid: 'unknown-session' } },
  ])('does not try to refresh with $label', async ({ cookies }) => {
    const { getAuth } = await loadSession()

    expect(await getAuth(request(cookies))).toBeNull()
    expect(redisSession.validateRefreshToken).not.toHaveBeenCalled()
  })

  it('rejects an invalid token without creating a session', async () => {
    const { getAuth } = await loadSession()
    redisSession.validateRefreshToken.mockResolvedValue(null)

    expect(await getAuth(request({ rid: 'refresh-token' }))).toBeNull()
    expect(redisSession.validateRefreshToken).toHaveBeenCalledWith('refresh-token', {
      ipAddress: '203.0.113.5',
      userAgent: 'Mozilla/5.0',
    })
    expect(db.session.create).not.toHaveBeenCalled()
  })

  it('burns the token of a deleted user without creating a session', async () => {
    const { getAuth } = await loadSession()
    db.user.findUnique.mockResolvedValue(null)

    expect(await getAuth(request({ rid: 'refresh-token' }))).toBeNull()
    expect(redisSession.deleteRefreshToken).toHaveBeenCalledWith('hash-1', 'user-1')
    expect(db.session.create).not.toHaveBeenCalled()
  })

  it('exchanges the one-time token for a new session in both stores', async () => {
    const { getAuth } = await loadSession()

    const auth = await getAuth(request({ sid: 'expired-session', rid: 'refresh-token' }))

    const id = auth?.session.id ?? ''
    expect(id).toMatch(/^[a-f0-9]{64}$/)
    expect(auth).toEqual({ ...expectedAuth, session: { ...expectedAuth.session, id } })
    expect(redisSession.deleteRefreshToken).toHaveBeenCalledExactlyOnceWith('hash-1', 'user-1')
    expect(db.session.create).toHaveBeenCalledExactlyOnceWith({
      data: { ...expectedAuth.session, id, createdAt: NOW },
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
      { sessionId: id, createdAt: NOW, expiresAt: EXPIRES_AT, browserSession: undefined }
    )
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith('sid', id, {
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      path: '/',
      expires: EXPIRES_AT,
    })
  })

  it('signs in a user without memberships when Redis and the cookie store both fail', async () => {
    const { getAuth } = await loadSession()
    db.user.findUnique.mockResolvedValue(dbUser([]))
    redisSession.createRedisSession.mockRejectedValue(new Error('redis down'))
    cookiesMock.mockRejectedValue(new Error('Cookies are read-only'))

    const auth = await getAuth(request({ rid: 'refresh-token' }))

    expect(auth).toEqual({
      ...expectedAuth,
      session: { ...expectedAuth.session, id: expect.stringMatching(/^[a-f0-9]{64}$/), workspaceId: null },
      workspace: null,
      membership: null,
    })
    expect(logger.warn).toHaveBeenCalledTimes(2)
  })

  it('stores null for an organization unit and role that are not assigned', async () => {
    const { getAuth } = await loadSession({ REDIS_SESSIONS_ENABLED: 'false' })
    db.user.findUnique.mockResolvedValue(
      dbUser([dbMembership({ role: 'admin', orgUnitId: undefined, customRoleId: null, customRole: null })])
    )

    const auth = await getAuth(request({ rid: 'refresh-token' }))

    expect(auth?.membership).toEqual({
      ...membership,
      role: 'admin',
      orgUnitId: null,
      customRoleId: null,
      customRoleName: null,
    })
    expect(redisSession.createRedisSession).not.toHaveBeenCalled()
  })
})
