import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()

const { redisMock, prismaMock } = vi.hoisted(() => {
  const redisMock = {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    sadd: vi.fn(async () => 1),
    srem: vi.fn(async () => 1),
    smembers: vi.fn(async () => [] as string[]),
    pipeline: vi.fn(),
  }
  const prismaMock = {
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    session: {
      create: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
  }
  return { redisMock, prismaMock }
})

vi.mock('@/lib/server/redis', () => ({
  redis: redisMock,
  deleteWithCache: vi.fn(),
  invalidateLocalCacheKey: vi.fn(),
}))

vi.mock('@/lib/server/db', () => ({ prisma: prismaMock }))

vi.mock('@/lib/server/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// vitest.setup.ts redis-session modulini global mock qiladi — bu yerda haqiqiy implementatsiya kerak.
const {
  getRedisSession,
  rotateSession,
  deleteOtherUserSessions,
  SESSION_ROTATION_GRACE_SECONDS,
} = await vi.importActual<typeof import('../redis-session')>('../redis-session')

const OLD_ID = 'a'.repeat(64)

function buildCachedSession(id: string) {
  const now = Date.now()
  return {
    session: {
      id,
      userId: 'user-1',
      workspaceId: 'ws-1',
      ipAddress: '127.0.0.1',
      userAgent: 'test',
      createdAt: new Date(now - 60 * 60 * 1000).toISOString(),
      expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
      rotatedAt: new Date(now - 20 * 60 * 1000).toISOString(),
    },
    user: { id: 'user-1', email: 'u@example.com', name: null, avatarUrl: null, isAdmin: false, createdAt: new Date().toISOString() },
    workspace: null,
    membership: null,
  }
}

describe('session rotation with grace period', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.clear()
    redisMock.get.mockImplementation(async (key: string) => store.get(key) ?? null)
    redisMock.set.mockImplementation(async (key: string, value: unknown, options?: { nx?: boolean }) => {
      if (options?.nx && store.has(key)) return null
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value))
      return 'OK'
    })
    redisMock.del.mockImplementation(async (...keys: string[]) => {
      keys.forEach((key) => store.delete(key))
      return keys.length
    })
    store.set(`session:${OLD_ID}`, JSON.stringify(buildCachedSession(OLD_ID)))
  })

  it('keeps the old session id usable as an alias of the new session during the grace period', async () => {
    const rotated = await rotateSession(OLD_ID)

    expect(rotated).not.toBeNull()
    const newId = rotated!.newSessionId
    expect(newId).toMatch(/^[a-f0-9]{64}$/)
    expect(newId).not.toBe(OLD_ID)

    // Old key is not deleted; it becomes a short-lived pointer.
    const oldKeySet = redisMock.set.mock.calls.find(([key]) => key === `session:${OLD_ID}`)
    expect(oldKeySet).toBeDefined()
    expect(oldKeySet?.[2]).toEqual({ ex: SESSION_ROTATION_GRACE_SECONDS })
    expect(redisMock.del).not.toHaveBeenCalledWith(`session:${OLD_ID}`)

    // DB shadow of the old session is shortened, not deleted.
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
      where: { id: OLD_ID },
      data: { expiresAt: expect.any(Date) },
    })
    expect(prismaMock.session.deleteMany).not.toHaveBeenCalled()

    // A parallel request still holding the old cookie resolves to the new session.
    const viaOldCookie = await getRedisSession(OLD_ID)
    expect(viaOldCookie?.session.id).toBe(newId)
    expect(viaOldCookie?.user.id).toBe('user-1')
  })

  it('does not rotate when another request already holds the rotation lock', async () => {
    store.set(`session_rotation_lock:${OLD_ID}`, '1')

    const rotated = await rotateSession(OLD_ID)

    expect(rotated).toBeNull()
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
    const oldSession = await getRedisSession(OLD_ID)
    expect(oldSession?.session.id).toBe(OLD_ID)
  })

  it('does not rotate an id that is already a rotation alias', async () => {
    const first = await rotateSession(OLD_ID)
    expect(first).not.toBeNull()
    store.delete(`session_rotation_lock:${OLD_ID}`)

    const second = await rotateSession(OLD_ID)

    expect(second).toBeNull()
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1)
  })

  it('rejects an expired rotation alias', async () => {
    store.set(
      `session:${OLD_ID}`,
      JSON.stringify({ rotatedTo: 'b'.repeat(64), userId: 'user-1', graceUntil: new Date(Date.now() - 1000).toISOString() })
    )
    store.set(`session:${'b'.repeat(64)}`, JSON.stringify(buildCachedSession('b'.repeat(64))))

    expect(await getRedisSession(OLD_ID)).toBeNull()
  })

  it('deleteOtherUserSessions keeps only the current session', async () => {
    const pipeline = {
      del: vi.fn().mockReturnThis(),
      srem: vi.fn().mockReturnThis(),
      exec: vi.fn(async () => []),
    }
    redisMock.pipeline.mockReturnValue(pipeline)
    redisMock.smembers.mockResolvedValue(['keep-me', 'other-1', 'other-2'])

    await deleteOtherUserSessions('user-1', 'keep-me')

    expect(pipeline.del).toHaveBeenCalledWith('session:other-1')
    expect(pipeline.del).toHaveBeenCalledWith('session:other-2')
    expect(pipeline.del).not.toHaveBeenCalledWith('session:keep-me')
    expect(pipeline.srem).toHaveBeenCalledWith('user_sessions:user-1', 'other-1', 'other-2')
  })
})
