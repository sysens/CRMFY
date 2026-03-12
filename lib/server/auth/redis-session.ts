import { redis, getWithCache, deleteWithCache, invalidateLocalCacheKey } from "../redis"
import crypto from "crypto"
import { logger } from "../logger"
import { isRequestContextCompatible, type RequestContext } from "./request-context"

export const SESSION_TTL_SECONDS = 24 * 60 * 60
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60
/** Session local cache: 10 min — Redis GET kamayadi (sahifa/API takroriy so‘rovlarda) */
const SESSION_LOCAL_CACHE_TTL = 10 * 60 * 1000
const SESSION_ROTATION_INTERVAL_MS = 15 * 60 * 1000

const SESSION_PREFIX = "session:"
const REFRESH_PREFIX = "refresh:"

const sessionLocalCache = new Map<string, { value: CachedSession; expiry: number }>()
const SESSION_LOCAL_CACHE_MAX_SIZE = 2000
const CLEANUP_INTERVAL = 60 * 1000

function cleanupExpiredEntries(): void {
  const now = Date.now()
  for (const [key, entry] of sessionLocalCache.entries()) {
    if (entry.expiry < now) {
      sessionLocalCache.delete(key)
    }
  }
}

function cleanupSessionCache(): void {
  cleanupExpiredEntries()
  
  if (sessionLocalCache.size > SESSION_LOCAL_CACHE_MAX_SIZE) {
    const entries = Array.from(sessionLocalCache.entries())
    const sorted = entries.sort((a, b) => a[1].expiry - b[1].expiry)
    const toRemove = sorted.slice(0, sessionLocalCache.size - SESSION_LOCAL_CACHE_MAX_SIZE + 100)
    toRemove.forEach(([k]) => sessionLocalCache.delete(k))
  }
}

let cleanupIntervalId: ReturnType<typeof setInterval> | null = null

function startCleanupInterval(): void {
  if (cleanupIntervalId) return
  cleanupIntervalId = setInterval(cleanupExpiredEntries, CLEANUP_INTERVAL)
  if (typeof cleanupIntervalId === 'object' && 'unref' in cleanupIntervalId) {
    cleanupIntervalId.unref()
  }
}

startCleanupInterval()

export function invalidateSessionCache(sessionId: string): void {
  sessionLocalCache.delete(sessionId)
}

interface SessionData {
  id: string
  userId: string
  workspaceId: string | null
  ipAddress: string
  userAgent: string
  createdAt: string
  expiresAt: string
  rotatedAt: string
}

interface UserSessionInfo {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: string
}

interface WorkspaceSessionInfo {
  id: string
  name: string
  hasBranches: boolean
  autoAssignLeads?: boolean
  createdAt: string
}

interface MembershipSessionInfo {
  workspaceId: string
  userId: string
  role: string
  branchId: string | null
  customRoleId?: string | null
  customRoleName?: string | null
}

export interface CachedSession {
  session: SessionData
  user: UserSessionInfo
  workspace: WorkspaceSessionInfo | null
  membership: MembershipSessionInfo | null
}

export async function createRedisSession(
  userId: string,
  workspaceId: string | null,
  user: UserSessionInfo,
  workspace: WorkspaceSessionInfo | null,
  membership: MembershipSessionInfo | null,
  ipAddress: string,
  userAgent: string
): Promise<SessionData> {
  const sessionId = crypto.randomBytes(32).toString("hex")
  const now = new Date()
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000)

  const sessionData: SessionData = {
    id: sessionId,
    userId,
    workspaceId,
    ipAddress,
    userAgent,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    rotatedAt: now.toISOString(),
  }

  const cachedSession: CachedSession = {
    session: sessionData,
    user,
    workspace,
    membership,
  }

  await redis.set(
    `${SESSION_PREFIX}${sessionId}`,
    JSON.stringify(cachedSession),
    { ex: SESSION_TTL_SECONDS }
  )

  await redis.sadd(`user_sessions:${userId}`, sessionId)

  return sessionData
}

export async function getRedisSession(sessionId: string): Promise<CachedSession | null> {
  const now = Date.now()
  const cached = sessionLocalCache.get(sessionId)
  if (cached && cached.expiry > now) {
    return cached.value
  }
  sessionLocalCache.delete(sessionId)

  try {
    const sessionKey = `${SESSION_PREFIX}${sessionId}`
    const data = await getWithCache<string>(sessionKey, { localTtl: SESSION_LOCAL_CACHE_TTL })
    if (!data) return null

    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const session = parsed as CachedSession

    if (new Date(session.session.expiresAt) < new Date()) {
      await deleteRedisSession(sessionId)
      return null
    }

    sessionLocalCache.set(sessionId, { value: session, expiry: now + SESSION_LOCAL_CACHE_TTL })
    cleanupSessionCache()

    return session
  } catch (error) {
    if (cached && cached.expiry > now - 300000) {
    logger.warn("[Session] Redis unavailable, using stale cache")
      return cached.value
    }
    logger.error({ err: error }, "[Session] Redis error")
    return null
  }
}

export async function deleteRedisSession(sessionId: string): Promise<void> {
  const sessionKey = `${SESSION_PREFIX}${sessionId}`
  sessionLocalCache.delete(sessionId)
  const data = await redis.get<string>(sessionKey)
  if (data) {
      try {
        const parsed = typeof data === "string" ? JSON.parse(data) : data
        const session = parsed as CachedSession
        await redis.srem(`user_sessions:${session.session.userId}`, sessionId)
      } catch (error) {
        logger.warn({ err: error, sessionId }, "[Session] Failed to parse session data during deletion")
      }
    }
  await redis.del(sessionKey)
  deleteWithCache(sessionKey)
}

export async function deleteAllUserSessions(userId: string): Promise<void> {
  const sessionIds = await redis.smembers(`user_sessions:${userId}`)
  
  if (sessionIds && sessionIds.length > 0) {
    for (const sid of sessionIds) {
      sessionLocalCache.delete(sid)
    }
    const pipeline = redis.pipeline()
    for (const sid of sessionIds) {
      pipeline.del(`${SESSION_PREFIX}${sid}`)
    }
    pipeline.del(`user_sessions:${userId}`)
    await pipeline.exec()
  }
}

export async function extendSession(sessionId: string): Promise<boolean> {
  sessionLocalCache.delete(sessionId)
  const data = await redis.get<string>(`${SESSION_PREFIX}${sessionId}`)
  if (!data) return false

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const session = parsed as CachedSession
    const newExpiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000)
    session.session.expiresAt = newExpiresAt.toISOString()

    await redis.set(
      `${SESSION_PREFIX}${sessionId}`,
      JSON.stringify(session),
      { ex: SESSION_TTL_SECONDS }
    )
    return true
  } catch (error) {
    logger.warn({ err: error, sessionId }, "[Session] Failed to extend session")
    return false
  }
}

export async function updateSessionWorkspace(
  sessionId: string,
  workspace: WorkspaceSessionInfo | null,
  membership: MembershipSessionInfo | null
): Promise<boolean> {
  sessionLocalCache.delete(sessionId)
  const data = await redis.get<string>(`${SESSION_PREFIX}${sessionId}`)
  if (!data) return false

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const session = parsed as CachedSession
    session.workspace = workspace
      ? {
          ...workspace,
          createdAt: workspace.createdAt || session.workspace?.createdAt || new Date().toISOString(),
        }
      : null
    session.membership = membership
    session.session.workspaceId = workspace?.id ?? null

    const remainingTtl = Math.max(
      0,
      Math.floor((new Date(session.session.expiresAt).getTime() - Date.now()) / 1000)
    )

    const sessionKey = `${SESSION_PREFIX}${sessionId}`
    await redis.set(
      sessionKey,
      JSON.stringify(session),
      { ex: remainingTtl || SESSION_TTL_SECONDS }
    )
    invalidateLocalCacheKey(sessionKey)
    return true
  } catch (error) {
    logger.warn({ err: error, sessionId }, "[Session] Failed to update session workspace")
    return false
  }
}

export async function updateSessionUser(
  sessionId: string,
  user: UserSessionInfo
): Promise<boolean> {
  invalidateSessionCache(sessionId)
  const data = await redis.get<string>(`${SESSION_PREFIX}${sessionId}`)
  if (!data) return false

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const session = parsed as CachedSession
    session.user = {
      ...user,
      createdAt: user.createdAt || session.user.createdAt || new Date().toISOString(),
    }

    const remainingTtl = Math.max(
      0,
      Math.floor((new Date(session.session.expiresAt).getTime() - Date.now()) / 1000)
    )

    const sessionKey = `${SESSION_PREFIX}${sessionId}`
    await redis.set(
      sessionKey,
      JSON.stringify(session),
      { ex: remainingTtl || SESSION_TTL_SECONDS }
    )
    invalidateLocalCacheKey(sessionKey)
    return true
  } catch (error) {
    logger.warn({ err: error, sessionId }, "[Session] Failed to update session user")
    return false
  }
}

interface RefreshTokenData {
  userId: string
  tokenHash: string
  ipAddress: string
  userAgent: string
  createdAt: string
  expiresAt: string
}

export async function createRefreshTokenRedis(
  userId: string,
  ipAddress: string,
  userAgent: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex")
  const tokenHash = hashRefreshToken(token)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + REFRESH_TTL_SECONDS * 1000)

  const refreshData: RefreshTokenData = {
    userId,
    tokenHash,
    ipAddress,
    userAgent,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  }

  await redis.set(
    `${REFRESH_PREFIX}${tokenHash}`,
    JSON.stringify(refreshData),
    { ex: REFRESH_TTL_SECONDS }
  )

  await redis.sadd(`user_refresh:${userId}`, tokenHash)

  return { token, expiresAt }
}

export async function validateRefreshToken(
  token: string,
  requestContext?: RequestContext
): Promise<RefreshTokenData | null> {
  const tokenHash = hashRefreshToken(token)
  const data = await redis.get<string>(`${REFRESH_PREFIX}${tokenHash}`)
  if (!data) return null

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const refreshData = parsed as RefreshTokenData

    if (new Date(refreshData.expiresAt) < new Date()) {
      await deleteRefreshToken(tokenHash, refreshData.userId)
      return null
    }

    if (
      requestContext &&
      !isRequestContextCompatible(
        {
          ipAddress: refreshData.ipAddress,
          userAgent: refreshData.userAgent,
        },
        requestContext,
        { strict: true }
      )
    ) {
      logger.warn(
        {
          userId: refreshData.userId,
          storedIp: refreshData.ipAddress,
          currentIp: requestContext.ipAddress,
        },
        "[Session Security] Refresh token context mismatch"
      )
      await deleteRefreshToken(tokenHash, refreshData.userId)
      return null
    }

      return refreshData
    } catch (error) {
      logger.warn({ err: error }, "[Session] Failed to validate refresh token")
      return null
    }
  }

export async function deleteRefreshToken(tokenHash: string, userId: string): Promise<void> {
  await redis.del(`${REFRESH_PREFIX}${tokenHash}`)
  await redis.srem(`user_refresh:${userId}`, tokenHash)
}

export async function deleteAllUserRefreshTokens(userId: string): Promise<void> {
  const tokenHashes = await redis.smembers(`user_refresh:${userId}`)
  
  if (tokenHashes && tokenHashes.length > 0) {
    const pipeline = redis.pipeline()
    for (const hash of tokenHashes) {
      pipeline.del(`${REFRESH_PREFIX}${hash}`)
    }
    pipeline.del(`user_refresh:${userId}`)
    await pipeline.exec()
  }
}

function hashRefreshToken(token: string): string {
  const secret = process.env.SESSION_SECRET
  if (!secret) {
    throw new Error("SESSION_SECRET environment variable must be set")
  }
  return crypto.createHash("sha256").update(token + secret).digest("hex")
}

export function needsSessionRotation(session: CachedSession): boolean {
  const rotatedAt = session.session.rotatedAt 
    ? new Date(session.session.rotatedAt).getTime() 
    : new Date(session.session.createdAt).getTime()
  return Date.now() - rotatedAt > SESSION_ROTATION_INTERVAL_MS
}

export async function rotateSession(
  oldSessionId: string
): Promise<{ newSessionId: string; session: CachedSession } | null> {
  const data = await redis.get<string>(`${SESSION_PREFIX}${oldSessionId}`)
  if (!data) return null

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const oldSession = parsed as CachedSession

    const newSessionId = crypto.randomBytes(32).toString("hex")
    const now = new Date()
    const remainingTtl = Math.max(
      0,
      Math.floor((new Date(oldSession.session.expiresAt).getTime() - Date.now()) / 1000)
    )

    if (remainingTtl <= 0) {
      await deleteRedisSession(oldSessionId)
      return null
    }

    const newSessionData: SessionData = {
      ...oldSession.session,
      id: newSessionId,
      rotatedAt: now.toISOString(),
    }

    const newCachedSession: CachedSession = {
      ...oldSession,
      session: newSessionData,
    }

    await redis.set(
      `${SESSION_PREFIX}${newSessionId}`,
      JSON.stringify(newCachedSession),
      { ex: remainingTtl }
    )

    await redis.sadd(`user_sessions:${oldSession.session.userId}`, newSessionId)
    
    sessionLocalCache.delete(oldSessionId)
    await redis.del(`${SESSION_PREFIX}${oldSessionId}`)
    await redis.srem(`user_sessions:${oldSession.session.userId}`, oldSessionId)

    sessionLocalCache.set(newSessionId, { 
      value: newCachedSession, 
      expiry: Date.now() + SESSION_LOCAL_CACHE_TTL 
    })

    return { newSessionId, session: newCachedSession }
    } catch (error) {
      logger.error({ err: error }, "[Session] Rotation error")
      return null
    }
  }
