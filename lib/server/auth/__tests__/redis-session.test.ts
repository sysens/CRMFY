import crypto from 'crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Redis o'rnida xotiradagi soxta ombor: natija chaqiruvlar emas, saqlangan holat bo'yicha tekshiriladi.
const { store, sets, redisMock, prismaMock, loggerMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  const sets = new Map<string, Set<string>>()

  const del = (...keys: string[]) =>
    keys.filter((key) => [store.delete(key), sets.delete(key)].includes(true)).length
  const srem = (key: string, ...members: string[]) =>
    members.filter((member) => sets.get(key)?.delete(member)).length

  const redisMock = {
    get: vi.fn(async (key: string): Promise<unknown> => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, options?: { nx?: boolean; xx?: boolean; ex?: number; px?: number }) => {
      if (options?.nx && store.has(key)) return null
      if (options?.xx && !store.has(key)) return null
      store.set(key, value)
      return 'OK'
    }),
    del: vi.fn(async (...keys: string[]) => del(...keys)),
    sadd: vi.fn(async (key: string, member: string) => {
      sets.set(key, (sets.get(key) ?? new Set<string>()).add(member))
      return 1
    }),
    srem: vi.fn(async (key: string, ...members: string[]) => srem(key, ...members)),
    smembers: vi.fn(async (key: string): Promise<string[] | null> => [...(sets.get(key) ?? [])]),
    mget: vi.fn(async (...keys: string[]) => keys.map((key) => store.get(key) ?? null)),
    pipeline: vi.fn(() => {
      const queue: Array<() => unknown> = []
      return {
        del: (key: string) => queue.push(() => del(key)),
        srem: (key: string, ...members: string[]) => queue.push(() => srem(key, ...members)),
        exec: async () => queue.map((run) => run()),
      }
    }),
  }
  const prismaMock = {
    $transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
    session: {
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
  }
  const loggerMock = { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
  return { store, sets, redisMock, prismaMock, loggerMock }
})

vi.mock('@/lib/server/redis', () => ({
  redis: redisMock,
  deleteWithCache: vi.fn(),
  invalidateLocalCacheKey: vi.fn(),
}))
vi.mock('@/lib/server/db', () => ({ prisma: prismaMock }))
vi.mock('@/lib/server/logger', () => ({ logger: loggerMock }))

// Dasturchining .env fayli standart muddatni o'zgartirmasin.
vi.stubEnv('SESSION_TTL_SECONDS', undefined)
// vitest.setup.ts bu modulni global mock qiladi — bu yerda haqiqiy implementatsiya kerak.
const importRedisSession = () => vi.importActual<typeof import('../redis-session')>('../redis-session')
const {
  createRedisSession,
  createRefreshTokenRedis,
  deleteAllUserRefreshTokens,
  deleteAllUserSessions,
  deleteOtherUserRefreshTokens,
  deleteOtherUserSessions,
  deleteRedisSession,
  deleteRefreshTokenByRawToken,
  getRedisSession,
  needsSessionRotation,
  rotateSession,
  updateSessionUser,
  updateSessionWorkspace,
  updateUserInAllSessions,
  validateRefreshToken,
} = await importRedisSession()

const NOW = new Date('2026-03-01T12:00:00.000Z')
const DAY_SECONDS = 24 * 60 * 60
const MONTH_SECONDS = 30 * DAY_SECONDS
const SID = 'sid-current'
const SESSION_KEY = `session:${SID}`
const USER_SESSIONS = 'user_sessions:user-1'
const USER_REFRESH = 'user_refresh:user-1'
const CORRUPT = '{not-json'

const fromNow = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString()

const user = {
  id: 'user-1',
  email: 'user@example.com',
  name: 'Test User',
  avatarUrl: null,
  isAdmin: false,
  createdAt: fromNow(-MONTH_SECONDS),
}
const workspace = {
  id: 'ws-1',
  name: 'Acme',
  hasBranches: false,
  structureMode: 'FLAT' as const,
  createdAt: fromNow(-MONTH_SECONDS),
}
const membership = { workspaceId: 'ws-1', userId: 'user-1', role: 'custom', branchId: null, departmentId: null }

function buildSession(id = SID, overrides: { userId?: string; expiresAt?: string; rotatedAt?: string; createdAt?: string } = {}) {
  return {
    session: {
      id,
      userId: 'user-1',
      workspaceId: 'ws-1',
      ipAddress: '192.0.2.10',
      userAgent: 'test-agent',
      createdAt: fromNow(-3600),
      expiresAt: fromNow(DAY_SECONDS),
      rotatedAt: fromNow(-3600),
      ...overrides,
    },
    user,
    workspace,
    membership,
  }
}

function seedSession(id = SID, overrides: Parameters<typeof buildSession>[1] = {}) {
  store.set(`session:${id}`, JSON.stringify(buildSession(id, overrides)))
  sets.set(USER_SESSIONS, (sets.get(USER_SESSIONS) ?? new Set<string>()).add(id))
}

const pointerTo = (rotatedTo: string, graceUntil = fromNow(30)) =>
  JSON.stringify({ rotatedTo, userId: 'user-1', graceUntil })

const readStored = (key: string) => JSON.parse(store.get(key) as string)
const members = (key: string) => [...(sets.get(key) ?? [])]

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: NOW })
  store.clear()
  sets.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('SESSION_TTL_SECONDS', () => {
  it.each([
    { raw: undefined, expected: MONTH_SECONDS, warned: false },
    { raw: '   ', expected: MONTH_SECONDS, warned: false },
    { raw: ' 3600 ', expected: 3600, warned: false },
    { raw: '0', expected: MONTH_SECONDS, warned: true },
    { raw: '-60', expected: MONTH_SECONDS, warned: true },
    { raw: 'forever', expected: MONTH_SECONDS, warned: true },
    { raw: '30d', expected: MONTH_SECONDS, warned: true },
    { raw: '1.5', expected: MONTH_SECONDS, warned: true },
  ])('reads "$raw" as $expected seconds', async ({ raw, expected, warned }) => {
    vi.resetModules()
    vi.stubEnv('SESSION_TTL_SECONDS', raw)

    const { SESSION_TTL_SECONDS } = await importRedisSession()

    expect(SESSION_TTL_SECONDS).toBe(expected)
    expect(loggerMock.warn).toHaveBeenCalledTimes(warned ? 1 : 0)
  })
})

describe('createRedisSession', () => {
  const create = (options?: Parameters<typeof createRedisSession>[7]) =>
    createRedisSession('user-1', 'ws-1', user, workspace, membership, '192.0.2.10', 'test-agent', options)

  it('stores a new session with a random id and the default lifetime', async () => {
    const session = await create()

    expect(session).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{64}$/),
      userId: 'user-1',
      workspaceId: 'ws-1',
      ipAddress: '192.0.2.10',
      userAgent: 'test-agent',
      createdAt: NOW.toISOString(),
      expiresAt: fromNow(MONTH_SECONDS),
      rotatedAt: NOW.toISOString(),
      browserSession: undefined,
    })
    expect(redisMock.set).toHaveBeenCalledWith(`session:${session.id}`, expect.any(String), { ex: MONTH_SECONDS })
    expect(await getRedisSession(session.id)).toMatchObject({ user, workspace, membership })
    expect(members(USER_SESSIONS)).toEqual([session.id])
  })

  it.each([
    { name: 'rounds a partial second up', lifetime: 90.5, ex: 91 },
    { name: 'never sends a zero ttl to Redis', lifetime: -10, ex: 1 },
  ])('$name', async ({ lifetime, ex }) => {
    const createdAt = new Date(NOW.getTime() - 5000)
    const expiresAt = new Date(createdAt.getTime() + lifetime * 1000)

    const session = await create({ sessionId: SID, createdAt, expiresAt, browserSession: true })

    expect(session).toMatchObject({
      id: SID,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      browserSession: true,
    })
    expect(redisMock.set).toHaveBeenCalledWith(SESSION_KEY, expect.any(String), { ex })
  })

  it('keeps the ids of other live sessions in the user set', async () => {
    seedSession('other-device')

    await create({ sessionId: SID })
    await vi.waitFor(() => expect(redisMock.mget).toHaveBeenCalledWith('session:other-device', SESSION_KEY))

    expect(members(USER_SESSIONS)).toEqual(['other-device', SID])
  })

  it('does not fail the login when pruning old ids fails', async () => {
    const error = new Error('redis down')
    redisMock.smembers.mockRejectedValueOnce(error)

    expect((await create({ sessionId: SID })).id).toBe(SID)
    await vi.waitFor(() =>
      expect(loggerMock.warn).toHaveBeenCalledWith(
        { err: error, userId: 'user-1' },
        '[Session] Failed to prune expired session ids'
      )
    )
  })

  it('skips pruning when the user set is already gone', async () => {
    redisMock.smembers.mockResolvedValueOnce(null)

    await create({ sessionId: SID })

    expect(redisMock.mget).not.toHaveBeenCalled()
    expect(loggerMock.warn).not.toHaveBeenCalled()
  })
})

describe('getRedisSession', () => {
  it('returns null for an unknown session without logging an error', async () => {
    seedSession('other-device')

    expect(await getRedisSession(SID)).toBeNull()
    expect(loggerMock.error).not.toHaveBeenCalled()
  })

  it('accepts a record that the client already parsed', async () => {
    store.set(SESSION_KEY, buildSession())

    expect(await getRedisSession(SID)).toEqual(buildSession())
  })

  it('removes an expired session together with its id in the user set', async () => {
    seedSession(SID, { expiresAt: fromNow(-1) })
    seedSession('other-device')

    expect(await getRedisSession(SID)).toBeNull()
    expect(store.has(SESSION_KEY)).toBe(false)
    expect(members(USER_SESSIONS)).toEqual(['other-device'])
  })

  it('follows an alias to the live session until the grace period ends', async () => {
    seedSession('sid-new')
    store.set(SESSION_KEY, pointerTo('sid-new', fromNow(60)))

    vi.setSystemTime(fromNow(60))
    expect((await getRedisSession(SID))?.session.id).toBe('sid-new')

    vi.setSystemTime(fromNow(60.001))
    expect(await getRedisSession(SID)).toBeNull()
    expect(store.has(SESSION_KEY)).toBe(false)
    expect(store.has('session:sid-new')).toBe(true)
  })

  it.each<{ name: string; target: string | null }>([
    { name: 'was revoked', target: null },
    { name: 'is an alias again', target: pointerTo('sid-third') },
    { name: 'belongs to another user', target: JSON.stringify(buildSession('sid-new', { userId: 'user-2' })) },
    { name: 'has expired', target: JSON.stringify(buildSession('sid-new', { expiresAt: fromNow(-1) })) },
  ])('rejects an alias when its target $name', async ({ target }) => {
    seedSession('sid-third')
    store.set(SESSION_KEY, pointerTo('sid-new'))
    if (target) store.set('session:sid-new', target)

    expect(await getRedisSession(SID)).toBeNull()
    expect(loggerMock.error).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'the record is corrupt', arrange: () => void store.set(SESSION_KEY, CORRUPT) },
    { name: 'Redis is down', arrange: () => void redisMock.get.mockRejectedValueOnce(new Error('redis down')) },
  ])('returns null and logs when $name', async ({ arrange }) => {
    arrange()

    expect(await getRedisSession(SID)).toBeNull()
    expect(loggerMock.error).toHaveBeenCalledWith({ err: expect.any(Error) }, '[Session] Redis error')
  })
})

describe('session deletion', () => {
  it('deletes a rotation alias and its id in the owner set', async () => {
    seedSession('sid-new')
    store.set(SESSION_KEY, pointerTo('sid-new'))
    sets.get(USER_SESSIONS)?.add(SID)

    await deleteRedisSession(SID)

    expect(store.has(SESSION_KEY)).toBe(false)
    expect(members(USER_SESSIONS)).toEqual(['sid-new'])
  })

  it('deletes a corrupt record even though its owner is unknown', async () => {
    store.set(SESSION_KEY, CORRUPT)

    await deleteRedisSession(SID)

    expect(store.has(SESSION_KEY)).toBe(false)
    expect(redisMock.srem).not.toHaveBeenCalled()
    expect(loggerMock.warn).toHaveBeenCalledTimes(1)
  })

  it('ignores a session that does not exist', async () => {
    seedSession('other-device')

    await deleteRedisSession(SID)

    expect(members(USER_SESSIONS)).toEqual(['other-device'])
    expect(store.has('session:other-device')).toBe(true)
  })

  it('deleteAllUserSessions revokes every session of that user only', async () => {
    seedSession(SID)
    seedSession('other-device')
    store.set('session:foreign', JSON.stringify(buildSession('foreign', { userId: 'user-2' })))
    sets.set('user_sessions:user-2', new Set(['foreign']))

    await deleteAllUserSessions('user-1')

    expect([...store.keys()]).toEqual(['session:foreign'])
    expect([...sets.keys()]).toEqual(['user_sessions:user-2'])
  })

  it.each([
    { name: 'deleteAllUserSessions', run: () => deleteAllUserSessions('user-1') },
    { name: 'deleteOtherUserSessions', run: () => deleteOtherUserSessions('user-1', SID) },
    { name: 'deleteAllUserRefreshTokens', run: () => deleteAllUserRefreshTokens('user-1') },
    { name: 'deleteOtherUserRefreshTokens', run: () => deleteOtherUserRefreshTokens('user-1') },
  ])('$name sends no empty pipeline when there is nothing to revoke', async ({ run }) => {
    redisMock.smembers.mockResolvedValueOnce(null)
    await run()
    await run()

    expect(redisMock.pipeline).not.toHaveBeenCalled()
  })
})

describe('updateSessionWorkspace', () => {
  const nextWorkspace = { ...workspace, id: 'ws-2', name: 'Beta', createdAt: fromNow(-DAY_SECONDS) }
  const nextMembership = { ...membership, workspaceId: 'ws-2', role: 'admin' }

  it('switches the workspace in Redis and in the DB without changing the lifetime', async () => {
    seedSession()

    expect(await updateSessionWorkspace(SID, nextWorkspace, nextMembership)).toBe(true)

    const expected = buildSession()
    expect(readStored(SESSION_KEY)).toEqual({
      ...expected,
      session: { ...expected.session, workspaceId: 'ws-2' },
      workspace: nextWorkspace,
      membership: nextMembership,
    })
    expect(redisMock.set).toHaveBeenCalledWith(SESSION_KEY, expect.any(String), { ex: DAY_SECONDS, xx: true })
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
      where: { id: SID },
      data: { workspaceId: 'ws-2' },
    })
  })

  it('drops the role together with the workspace when the user loses access', async () => {
    seedSession()

    expect(await updateSessionWorkspace(SID, null, null)).toBe(true)
    expect(readStored(SESSION_KEY)).toMatchObject({
      session: { workspaceId: null },
      workspace: null,
      membership: null,
    })
    expect(prismaMock.session.updateMany).toHaveBeenLastCalledWith({
      where: { id: SID },
      data: { workspaceId: null },
    })
  })

  it.each([
    { name: 'the cached date', cached: workspace, expected: workspace.createdAt },
    { name: 'the current time', cached: null, expected: NOW.toISOString() },
  ])('fills a missing workspace creation date with $name', async ({ cached, expected }) => {
    store.set(SESSION_KEY, { ...buildSession(), workspace: cached })

    await updateSessionWorkspace(SID, { ...workspace, createdAt: '' }, membership)

    expect(readStored(SESSION_KEY).workspace.createdAt).toBe(expected)
  })

  it('switches the DB copy but reports no cache write for a session missing in Redis', async () => {
    expect(await updateSessionWorkspace(SID, nextWorkspace, nextMembership)).toBe(false)
    expect(prismaMock.session.updateMany).toHaveBeenCalledTimes(1)
    expect(store.has(SESSION_KEY)).toBe(false)
  })

  it('still switches the Redis session when the DB is down', async () => {
    seedSession()
    prismaMock.session.updateMany.mockRejectedValue(new Error('db down'))

    expect(await updateSessionWorkspace(SID, nextWorkspace, nextMembership)).toBe(true)
    expect(readStored(SESSION_KEY).session.workspaceId).toBe('ws-2')
  })
})

describe('updateSessionUser', () => {
  it('replaces the profile and keeps the lifetime of the session', async () => {
    seedSession()
    const renamed = { ...user, name: 'New Name', createdAt: fromNow(-10) }

    expect(await updateSessionUser(SID, renamed)).toBe(true)
    expect(readStored(SESSION_KEY)).toEqual({ ...buildSession(), user: renamed })
    expect(redisMock.set).toHaveBeenCalledWith(SESSION_KEY, expect.any(String), { ex: DAY_SECONDS, xx: true })
  })

  it.each([
    { name: 'the cached date', cachedDate: user.createdAt, expected: user.createdAt },
    { name: 'the current time', cachedDate: '', expected: NOW.toISOString() },
  ])('fills a missing registration date with $name', async ({ cachedDate, expected }) => {
    store.set(SESSION_KEY, { ...buildSession(), user: { ...user, createdAt: cachedDate } })

    await updateSessionUser(SID, { ...user, createdAt: '' })

    expect(readStored(SESSION_KEY).user.createdAt).toBe(expected)
  })

  it('updateUserInAllSessions does nothing for a user without sessions', async () => {
    redisMock.smembers.mockResolvedValueOnce(null)

    await updateUserInAllSessions(user)

    expect(redisMock.set).not.toHaveBeenCalled()
  })
})

describe('session writers', () => {
  const writers = [
    { name: 'updateSessionWorkspace', write: () => updateSessionWorkspace(SID, workspace, membership) },
    { name: 'updateSessionUser', write: () => updateSessionUser(SID, user) },
  ]

  beforeEach(() => {
    prismaMock.session.updateMany.mockResolvedValue({ count: 0 })
  })

  it.each(writers)('$name does not create a session that is missing', async ({ write }) => {
    expect(await write()).toBe(false)
    expect(store.size).toBe(0)
  })

  it.each(writers)('$name does not bring back a session revoked between its read and its write', async ({ write }) => {
    redisMock.get.mockResolvedValueOnce(JSON.stringify(buildSession()))

    expect(await write()).toBe(false)
    expect(store.size).toBe(0)
  })

  it.each(writers)('$name does not overwrite a rotation alias', async ({ write }) => {
    const pointer = pointerTo('sid-new')
    store.set(SESSION_KEY, pointer)

    expect(await write()).toBe(false)
    expect(store.get(SESSION_KEY)).toBe(pointer)
    expect(loggerMock.warn).not.toHaveBeenCalled()
  })

  it.each(writers)('$name leaves a corrupt record alone and logs it', async ({ write }) => {
    store.set(SESSION_KEY, CORRUPT)

    expect(await write()).toBe(false)
    expect(store.get(SESSION_KEY)).toBe(CORRUPT)
    expect(loggerMock.warn).toHaveBeenCalledWith(
      { err: expect.any(SyntaxError), sessionId: SID },
      expect.stringContaining('[Session] Failed to')
    )
  })

  it.each(writers)('$name does not bring an expired session back to life', async ({ write }) => {
    seedSession(SID, { expiresAt: fromNow(-1) })

    await write()

    expect(await getRedisSession(SID)).toBeNull()
    expect(store.has(SESSION_KEY)).toBe(false)
  })
})

describe('refresh tokens', () => {
  const context = { ipAddress: '10.0.1.5', userAgent: 'Mozilla/5.0 (X11)' }
  const issue = () => createRefreshTokenRedis('user-1', context.ipAddress, context.userAgent)
  const hashOf = (token: string) =>
    crypto.createHash('sha256').update(`${token}test-secret`).digest('hex')

  beforeEach(() => {
    vi.stubEnv('SESSION_SECRET', 'test-secret')
  })

  it('stores only the salted hash of a new token for 30 days', async () => {
    const { token, expiresAt } = await issue()

    expect(token).toMatch(/^[a-f0-9]{64}$/)
    expect(expiresAt.toISOString()).toBe(fromNow(MONTH_SECONDS))
    expect(redisMock.set).toHaveBeenCalledWith(`refresh:${hashOf(token)}`, expect.any(String), { ex: MONTH_SECONDS })
    expect(readStored(`refresh:${hashOf(token)}`)).toEqual({
      userId: 'user-1',
      tokenHash: hashOf(token),
      ...context,
      createdAt: NOW.toISOString(),
      expiresAt: fromNow(MONTH_SECONDS),
    })
    expect(members(USER_REFRESH)).toEqual([hashOf(token)])
    expect(JSON.stringify([...store])).not.toContain(token)
  })

  it('refuses to work without SESSION_SECRET', async () => {
    vi.stubEnv('SESSION_SECRET', '')

    await expect(issue()).rejects.toThrow('SESSION_SECRET environment variable must be set')
    await expect(validateRefreshToken('any')).rejects.toThrow('SESSION_SECRET environment variable must be set')
    expect(store.size).toBe(0)
  })

  it.each([
    { name: 'no context is given', current: undefined },
    { name: 'the context is the same', current: context },
    { name: 'only the browser version and the last ip parts changed', current: { ipAddress: '10.0.99.7', userAgent: 'Mozilla/6.0' } },
  ])('accepts a token when $name', async ({ current }) => {
    const { token } = await issue()
    const key = `refresh:${hashOf(token)}`
    store.set(key, readStored(key))

    expect(await validateRefreshToken(token, current)).toMatchObject({ userId: 'user-1', tokenHash: hashOf(token) })
    expect(members(USER_REFRESH)).toEqual([hashOf(token)])
  })

  it.each([
    { name: 'another browser', current: { ...context, userAgent: 'curl/8.0' } },
    { name: 'another network', current: { ...context, ipAddress: '198.51.100.10' } },
  ])('revokes a token that comes from $name', async ({ current }) => {
    const { token } = await issue()

    expect(await validateRefreshToken(token, current)).toBeNull()
    expect(await validateRefreshToken(token, context)).toBeNull()
    expect(members(USER_REFRESH)).toEqual([])
    expect(loggerMock.warn).toHaveBeenCalledWith(
      { userId: 'user-1', storedIp: context.ipAddress, currentIp: current.ipAddress },
      '[Session Security] Refresh token context mismatch'
    )
  })

  it('accepts a token until its expiry and then deletes it', async () => {
    const { token } = await issue()

    vi.setSystemTime(fromNow(MONTH_SECONDS))
    expect((await validateRefreshToken(token))?.userId).toBe('user-1')

    vi.setSystemTime(fromNow(MONTH_SECONDS + 0.001))
    expect(await validateRefreshToken(token)).toBeNull()
    expect(store.size).toBe(0)
    expect(members(USER_REFRESH)).toEqual([])
  })

  it('rejects unknown and corrupt tokens', async () => {
    store.set(`refresh:${hashOf('corrupt')}`, CORRUPT)

    expect(await validateRefreshToken('unknown')).toBeNull()
    expect(loggerMock.warn).not.toHaveBeenCalled()
    expect(await validateRefreshToken('corrupt')).toBeNull()
    expect(loggerMock.warn).toHaveBeenCalledWith(
      { err: expect.any(SyntaxError) },
      '[Session] Failed to validate refresh token'
    )
  })

  it.each([
    { name: 'a JSON string', parsed: false },
    { name: 'a parsed object', parsed: true },
  ])('deleteRefreshTokenByRawToken revokes one token stored as $name', async ({ parsed }) => {
    const { token } = await issue()
    const { token: otherToken } = await issue()
    const key = `refresh:${hashOf(token)}`
    if (parsed) store.set(key, readStored(key))

    await deleteRefreshTokenByRawToken(token)

    expect([...store.keys()]).toEqual([`refresh:${hashOf(otherToken)}`])
    expect(members(USER_REFRESH)).toEqual([hashOf(otherToken)])
  })

  it('deleteRefreshTokenByRawToken removes a corrupt record and ignores an unknown token', async () => {
    const { token } = await issue()
    store.set(`refresh:${hashOf('corrupt')}`, CORRUPT)

    await deleteRefreshTokenByRawToken('corrupt')
    await deleteRefreshTokenByRawToken('unknown')

    expect([...store.keys()]).toEqual([`refresh:${hashOf(token)}`])
    expect(members(USER_REFRESH)).toEqual([hashOf(token)])
  })

  it('deleteAllUserRefreshTokens revokes every token of that user only', async () => {
    await issue()
    await issue()
    const foreign = await createRefreshTokenRedis('user-2', context.ipAddress, context.userAgent)

    await deleteAllUserRefreshTokens('user-1')

    expect([...store.keys()]).toEqual([`refresh:${hashOf(foreign.token)}`])
    expect([...sets.keys()]).toEqual(['user_refresh:user-2'])
  })

  it('deleteOtherUserRefreshTokens keeps the token of the current device', async () => {
    const current = await issue()
    const other = await issue()

    await deleteOtherUserRefreshTokens('user-1', current.token)

    expect((await validateRefreshToken(current.token))?.userId).toBe('user-1')
    expect(await validateRefreshToken(other.token)).toBeNull()
    expect(members(USER_REFRESH)).toEqual([hashOf(current.token)])
  })

  it('deleteOtherUserRefreshTokens revokes everything when no token is kept', async () => {
    await issue()
    await issue()

    await deleteOtherUserRefreshTokens('user-1', null)

    expect(store.size).toBe(0)
    expect(members(USER_REFRESH)).toEqual([])
  })
})

describe('needsSessionRotation', () => {
  it.each([
    { rotatedAt: fromNow(-900), createdAt: fromNow(-MONTH_SECONDS), expected: false },
    { rotatedAt: fromNow(-900.001), createdAt: fromNow(-MONTH_SECONDS), expected: true },
    // rotatedAt yozilmagan eski sessiyalar yaratilgan vaqt bo'yicha baholanadi
    { rotatedAt: '', createdAt: fromNow(-900), expected: false },
    { rotatedAt: '', createdAt: fromNow(-900.001), expected: true },
  ])('returns $expected for rotatedAt "$rotatedAt" and createdAt "$createdAt"', ({ expected, ...dates }) => {
    expect(needsSessionRotation(buildSession(SID, dates))).toBe(expected)
  })
})

describe('rotateSession failures and limits', () => {
  it('keeps the original expiry and never lets the alias outlive the session', async () => {
    seedSession(SID, { expiresAt: fromNow(10.5) })

    const rotated = await rotateSession(SID)

    const newKey = `session:${rotated?.newSessionId}`
    expect(rotated?.session.session).toMatchObject({ expiresAt: fromNow(10.5), rotatedAt: NOW.toISOString() })
    expect(redisMock.set).toHaveBeenCalledWith(newKey, expect.any(String), { ex: 10 })
    expect(redisMock.set).toHaveBeenCalledWith(SESSION_KEY, expect.any(String), { ex: 10, xx: true })
    expect(readStored(SESSION_KEY)).toEqual({
      rotatedTo: rotated?.newSessionId,
      userId: 'user-1',
      graceUntil: fromNow(10),
    })
    // Eski ID ham to'plamda qoladi: "barcha sessiyalarni bekor qilish" uni ham o'chirishi kerak.
    expect(members(USER_SESSIONS)).toEqual([SID, rotated?.newSessionId])
  })

  it('does not renew a session that is revoked in the database but still in Redis', async () => {
    seedSession()
    prismaMock.session.update.mockRejectedValue(new Error('No record was found for an update'))

    expect(await rotateSession(SID)).toBeNull()
    expect([...store.keys()].filter((key) => key.startsWith('session:'))).toEqual([SESSION_KEY])
    expect(members(USER_SESSIONS)).toEqual([SID])
  })

  it('leaves nothing behind when the session is revoked during the rotation', async () => {
    seedSession()
    prismaMock.$transaction.mockImplementationOnce(async () => {
      store.delete(SESSION_KEY)
      sets.delete(USER_SESSIONS)
      return []
    })

    expect(await rotateSession(SID)).toBeNull()
    expect([...store.keys()].filter((key) => key.startsWith('session:'))).toEqual([])
    expect(members(USER_SESSIONS)).toEqual([])
    expect(prismaMock.session.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: expect.stringMatching(/^[a-f0-9]{64}$/) },
    })
  })

  it('returns null for a session that is already gone', async () => {
    expect(await rotateSession(SID)).toBeNull()
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
  })

  it('deletes an expired session instead of rotating it', async () => {
    seedSession(SID, { expiresAt: fromNow(-1) })

    expect(await rotateSession(SID)).toBeNull()
    expect(store.has(SESSION_KEY)).toBe(false)
    expect(members(USER_SESSIONS)).toEqual([])
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: 'the lock cannot be taken',
      arrange: () => void redisMock.set.mockRejectedValueOnce(new Error('redis down')),
      log: loggerMock.warn,
      message: '[Session] Failed to acquire rotation lock',
    },
    {
      name: 'the DB copy cannot be written',
      arrange: () => void prismaMock.$transaction.mockRejectedValueOnce(new Error('db down')),
      log: loggerMock.warn,
      message: '[Session] Failed to rotate DB session shadow',
    },
    {
      name: 'the new record cannot be written',
      arrange: () =>
        void redisMock.set.mockResolvedValueOnce('OK').mockRejectedValueOnce(new Error('redis down')),
      log: loggerMock.error,
      message: '[Session] Rotation error',
    },
  ])('leaves the old session usable when $name', async ({ arrange, log, message }) => {
    seedSession()
    arrange()

    expect(await rotateSession(SID)).toBeNull()
    expect((await getRedisSession(SID))?.session.id).toBe(SID)
    expect([...store.keys()].filter((key) => key.startsWith('session:'))).toEqual([SESSION_KEY])
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ err: expect.any(Error) }), message)
  })
})
