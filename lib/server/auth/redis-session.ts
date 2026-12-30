import type { WorkspaceStructureMode } from "@prisma/client"
import { redis, deleteWithCache, invalidateLocalCacheKey } from "../redis"
import crypto from "crypto"
import { logger } from "../logger"
import { prisma } from "../db"
import { isRequestContextCompatible, type RequestContext } from "./request-context"

const DEFAULT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const rawValue = process.env[name]?.trim()
  if (!rawValue) return fallback

  const parsedValue = Number.parseInt(rawValue, 10)
  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    logger.warn({ name, rawValue, fallback }, "[Session] Invalid duration env value, using fallback")
    return fallback
  }

  return parsedValue
}

export const SESSION_TTL_SECONDS = readPositiveIntegerEnv(
  "SESSION_TTL_SECONDS",
  DEFAULT_SESSION_TTL_SECONDS
)
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60
const SESSION_ROTATION_INTERVAL_MS = 15 * 60 * 1000
/**
 * Rotation'dan keyin eski session ID shu muddat davomida yangi sessiyaga "alias" bo'lib
 * qoladi — parallel so'rovlar (eski cookie bilan) 401 olmasligi uchun.
 */
export const SESSION_ROTATION_GRACE_SECONDS = 60
const SESSION_ROTATION_LOCK_MS = 10_000

const SESSION_PREFIX = "session:"
const REFRESH_PREFIX = "refresh:"
const SESSION_ROTATION_LOCK_PREFIX = "session_rotation_lock:"

/**
 * Rotate qilingan eski session kaliti o'rnida qisqa muddat saqlanadigan ko'rsatkich.
 */
interface RotatedSessionPointer {
  rotatedTo: string
  userId: string
  graceUntil: string
}

function isRotatedSessionPointer(value: unknown): value is RotatedSessionPointer {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { rotatedTo?: unknown }).rotatedTo === "string" &&
    !("session" in value)
  )
}

function parseSessionRecord(data: unknown): unknown {
  return typeof data === "string" ? JSON.parse(data) : data
}

export function invalidateSessionCache(sessionId: string): void {
  invalidateLocalCacheKey(`${SESSION_PREFIX}${sessionId}`)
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
  /** true — cookie brauzer yopilguncha yashaydi; rotatsiyada ham muddatsiz qoladi */
  browserSession?: boolean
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
  structureMode: WorkspaceStructureMode
  autoAssignLeads?: boolean
  createdAt: string
}

interface MembershipSessionInfo {
  workspaceId: string
  userId: string
  role: string
  branchId: string | null
  departmentId: string | null
  orgUnitId?: string | null
  customRoleId?: string | null
  customRoleName?: string | null
}

export interface CachedSession {
  session: SessionData
  user: UserSessionInfo
  workspace: WorkspaceSessionInfo | null
  membership: MembershipSessionInfo | null
}

interface CreateRedisSessionOptions {
  sessionId?: string
  createdAt?: Date
  expiresAt?: Date
  browserSession?: boolean
}

/** Login boshqa qurilmalar sessiyasini o'chirmaydi, shuning uchun tugagan ID'lar to'plamda yig'ilib qolmasin. */
async function pruneExpiredSessionIds(userId: string): Promise<void> {
  const setKey = `user_sessions:${userId}`
  const sessionIds = await redis.smembers(setKey)
  if (!sessionIds?.length) return

  const records = await redis.mget(...sessionIds.map((sid) => `${SESSION_PREFIX}${sid}`))
  const expiredIds = sessionIds.filter((_, index) => records[index] === null)
  if (expiredIds.length > 0) await redis.srem(setKey, ...expiredIds)
}

export async function createRedisSession(
  userId: string,
  workspaceId: string | null,
  user: UserSessionInfo,
  workspace: WorkspaceSessionInfo | null,
  membership: MembershipSessionInfo | null,
  ipAddress: string,
  userAgent: string,
  options: CreateRedisSessionOptions = {}
): Promise<SessionData> {
  const sessionId = options.sessionId ?? crypto.randomBytes(32).toString("hex")
  const now = options.createdAt ?? new Date()
  const expiresAt = options.expiresAt ?? new Date(now.getTime() + SESSION_TTL_SECONDS * 1000)
  const ttlSeconds = Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000))

  const sessionData: SessionData = {
    id: sessionId,
    userId,
    workspaceId,
    ipAddress,
    userAgent,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    rotatedAt: now.toISOString(),
    browserSession: options.browserSession,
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
    { ex: ttlSeconds }
  )

  await redis.sadd(`user_sessions:${userId}`, sessionId)

  void pruneExpiredSessionIds(userId).catch((error: unknown) => {
    logger.warn({ err: error, userId }, "[Session] Failed to prune expired session ids")
  })

  return sessionData
}

async function syncDbSessionWorkspaceShadow(
  sessionId: string,
  workspaceId: string | null
): Promise<boolean> {
  try {
    const result = await prisma.session.updateMany({
      where: { id: sessionId },
      data: { workspaceId },
    })
    return result.count > 0
  } catch (error) {
    logger.warn({ err: error, sessionId, workspaceId }, "[Session] Failed to sync DB workspace shadow")
    return false
  }
}

/**
 * Session'ni o'qiydi. Agar `sessionId` yaqinda rotate qilingan bo'lsa (grace oralig'ida),
 * yangi (jonli) sessiya qaytariladi — bunda `result.session.id !== sessionId` bo'ladi va
 * chaqiruvchi cookie'ni yangi ID bilan yangilashi kerak.
 */
export async function getRedisSession(sessionId: string): Promise<CachedSession | null> {
  try {
    const sessionKey = `${SESSION_PREFIX}${sessionId}`
    const data = await redis.get<string>(sessionKey)
    if (!data) return null

    const parsed = parseSessionRecord(data)

    if (isRotatedSessionPointer(parsed)) {
      if (new Date(parsed.graceUntil).getTime() < Date.now()) {
        await redis.del(sessionKey)
        return null
      }

      const targetData = await redis.get<string>(`${SESSION_PREFIX}${parsed.rotatedTo}`)
      if (!targetData) return null
      const target = parseSessionRecord(targetData)
      // Faqat bitta "hop" ruxsat etiladi.
      if (isRotatedSessionPointer(target)) return null

      const targetSession = target as CachedSession
      if (
        targetSession.session.userId !== parsed.userId ||
        new Date(targetSession.session.expiresAt) < new Date()
      ) {
        return null
      }
      return targetSession
    }

    const session = parsed as CachedSession

    if (new Date(session.session.expiresAt) < new Date()) {
      await deleteRedisSession(sessionId)
      return null
    }

    return session
  } catch (error) {
    logger.error({ err: error }, "[Session] Redis error")
    return null
  }
}

export async function deleteRedisSession(sessionId: string): Promise<void> {
  const sessionKey = `${SESSION_PREFIX}${sessionId}`
  invalidateLocalCacheKey(sessionKey)
  const data = await redis.get<string>(sessionKey)
  if (data) {
      try {
        const parsed = parseSessionRecord(data)
        const userId = isRotatedSessionPointer(parsed)
          ? parsed.userId
          : (parsed as CachedSession).session.userId
        await redis.srem(`user_sessions:${userId}`, sessionId)
      } catch (error) {
        logger.warn({ err: error, sessionId }, "[Session] Failed to parse session data during deletion")
      }
    }
  await redis.del(sessionKey)
  deleteWithCache(sessionKey)
}

/**
 * Foydalanuvchining joriy sessiyadan boshqa barcha Redis sessiyalarini o'chiradi
 * (masalan, parol o'zgartirilganda).
 */
export async function deleteOtherUserSessions(userId: string, keepSessionId: string): Promise<void> {
  const sessionIds = await redis.smembers(`user_sessions:${userId}`)
  const toDelete = (sessionIds ?? []).filter((sid) => sid !== keepSessionId)
  if (toDelete.length === 0) return

  const pipeline = redis.pipeline()
  for (const sid of toDelete) {
    invalidateLocalCacheKey(`${SESSION_PREFIX}${sid}`)
    pipeline.del(`${SESSION_PREFIX}${sid}`)
  }
  pipeline.srem(`user_sessions:${userId}`, ...toDelete)
  await pipeline.exec()
}

export async function deleteAllUserSessions(userId: string): Promise<void> {
  const sessionIds = await redis.smembers(`user_sessions:${userId}`)
  
  if (sessionIds && sessionIds.length > 0) {
    const pipeline = redis.pipeline()
    for (const sid of sessionIds) {
      pipeline.del(`${SESSION_PREFIX}${sid}`)
    }
    pipeline.del(`user_sessions:${userId}`)
    await pipeline.exec()
  }
}

export async function extendSession(sessionId: string): Promise<boolean> {
  invalidateLocalCacheKey(`${SESSION_PREFIX}${sessionId}`)
  const data = await redis.get<string>(`${SESSION_PREFIX}${sessionId}`)
  if (!data) return false

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    if (isRotatedSessionPointer(parsed)) return false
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
  invalidateLocalCacheKey(`${SESSION_PREFIX}${sessionId}`)
  const data = await redis.get<string>(`${SESSION_PREFIX}${sessionId}`)
  const dbUpdatedWithoutCache = await syncDbSessionWorkspaceShadow(sessionId, workspace?.id ?? null)
  if (!data) return dbUpdatedWithoutCache

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    if (isRotatedSessionPointer(parsed)) return dbUpdatedWithoutCache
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
    await syncDbSessionWorkspaceShadow(sessionId, workspace?.id ?? null)
    return true
  } catch (error) {
    logger.warn({ err: error, sessionId }, "[Session] Failed to update session workspace")
    return dbUpdatedWithoutCache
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
    if (isRotatedSessionPointer(parsed)) return false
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

/** Foydalanuvchining barcha keshlangan sessiyalaridagi profilini yangilaydi (masalan, email tasdiqlanganda). */
export async function updateUserInAllSessions(user: UserSessionInfo): Promise<void> {
  const sessionIds = await redis.smembers(`user_sessions:${user.id}`)
  await Promise.all((sessionIds ?? []).map((sid) => updateSessionUser(sid, user)))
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

export async function deleteRefreshTokenByRawToken(token: string): Promise<void> {
  const tokenHash = hashRefreshToken(token)
  const data = await redis.get<string>(`${REFRESH_PREFIX}${tokenHash}`)
  if (!data) {
    await redis.del(`${REFRESH_PREFIX}${tokenHash}`)
    return
  }

  try {
    const parsed = typeof data === "string" ? JSON.parse(data) : data
    const refreshData = parsed as RefreshTokenData
    await deleteRefreshToken(tokenHash, refreshData.userId)
  } catch (error) {
    logger.warn({ err: error }, "[Session] Failed to parse refresh token during deletion")
    await redis.del(`${REFRESH_PREFIX}${tokenHash}`)
  }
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

/**
 * Foydalanuvchining barcha refresh tokenlarini o'chiradi, ixtiyoriy ravishda joriy
 * qurilmadagi (cookie'dagi) tokenni saqlab qoladi.
 */
export async function deleteOtherUserRefreshTokens(
  userId: string,
  keepRawToken?: string | null
): Promise<void> {
  const keepHash = keepRawToken ? hashRefreshToken(keepRawToken) : null
  const tokenHashes = await redis.smembers(`user_refresh:${userId}`)
  const toDelete = (tokenHashes ?? []).filter((hash) => hash !== keepHash)
  if (toDelete.length === 0) return

  const pipeline = redis.pipeline()
  for (const hash of toDelete) {
    pipeline.del(`${REFRESH_PREFIX}${hash}`)
  }
  pipeline.srem(`user_refresh:${userId}`, ...toDelete)
  await pipeline.exec()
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
  // Bir sessiyani parallel so'rovlar bir vaqtda rotate qilmasligi uchun qisqa lock (SET NX).
  // Lock olinmasa, chaqiruvchi joriy sessiya bilan davom etadi.
  const lockKey = `${SESSION_ROTATION_LOCK_PREFIX}${oldSessionId}`
  try {
    const lockResult = await redis.set(lockKey, "1", { nx: true, px: SESSION_ROTATION_LOCK_MS })
    if (lockResult !== "OK") {
      return null
    }
  } catch (error) {
    logger.warn({ err: error }, "[Session] Failed to acquire rotation lock")
    return null
  }

  const data = await redis.get<string>(`${SESSION_PREFIX}${oldSessionId}`)
  if (!data) return null

  try {
    const parsed = parseSessionRecord(data)
    if (isRotatedSessionPointer(parsed)) {
      // Allaqachon rotate qilingan (grace alias).
      return null
    }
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

    const graceSeconds = Math.max(1, Math.min(SESSION_ROTATION_GRACE_SECONDS, remainingTtl))
    const graceUntil = new Date(now.getTime() + graceSeconds * 1000)

    const newSessionData: SessionData = {
      ...oldSession.session,
      id: newSessionId,
      rotatedAt: now.toISOString(),
    }

    const newCachedSession: CachedSession = {
      ...oldSession,
      session: newSessionData,
    }

    try {
      await prisma.$transaction([
        prisma.session.create({
          data: {
            id: newSessionId,
            userId: oldSession.session.userId,
            workspaceId: oldSession.session.workspaceId,
            expiresAt: new Date(oldSession.session.expiresAt),
            ipAddress: oldSession.session.ipAddress,
            userAgent: oldSession.session.userAgent,
            createdAt: new Date(oldSession.session.createdAt),
          },
        }),
        // Eski DB shadow darhol o'chirilmaydi — grace oralig'idan keyin muddati tugaydi.
        prisma.session.updateMany({
          where: { id: oldSessionId },
          data: { expiresAt: graceUntil },
        }),
      ])
    } catch (error) {
      logger.warn({ err: error, oldSessionId, newSessionId }, "[Session] Failed to rotate DB session shadow")
      return null
    }

    await redis.set(
      `${SESSION_PREFIX}${newSessionId}`,
      JSON.stringify(newCachedSession),
      { ex: remainingTtl }
    )

    await redis.sadd(`user_sessions:${oldSession.session.userId}`, newSessionId)

    // Eski kalit o'rniga qisqa muddatli ko'rsatkich: parallel so'rovlar (eski cookie bilan)
    // yangi sessiyaga yo'naltiriladi. Eski ID `user_sessions` to'plamida qoladi, shuning uchun
    // "barcha sessiyalarni bekor qilish" uni ham o'chiradi.
    const pointer: RotatedSessionPointer = {
      rotatedTo: newSessionId,
      userId: oldSession.session.userId,
      graceUntil: graceUntil.toISOString(),
    }
    invalidateLocalCacheKey(`${SESSION_PREFIX}${oldSessionId}`)
    await redis.set(
      `${SESSION_PREFIX}${oldSessionId}`,
      JSON.stringify(pointer),
      { ex: graceSeconds }
    )
    invalidateLocalCacheKey(`${SESSION_PREFIX}${newSessionId}`)

    return { newSessionId, session: newCachedSession }
    } catch (error) {
      logger.error({ err: error }, "[Session] Rotation error")
      return null
    }
  }
