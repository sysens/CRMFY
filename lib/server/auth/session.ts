/**
 * ============================================
 * SESSION MANAGEMENT MODULE
 * ============================================
 * 
 * Bu modul foydalanuvchi sessiyalarini boshqaradi:
 * - Session yaratish va o'chirish
 * - Redis orqali session keshlash
 * - Cookie bilan ishlash
 * - Session rotation (xavfsizlik uchun)
 * - IP/UserAgent validation
 * 
 * Asosiy funksiyalar:
 * - getSession() - Joriy sessiyani olish
 * - createSession() - Yangi sessiya yaratish
 * - getAuth() - To'liq autentifikatsiya kontekstini olish
 * - switchWorkspace() - Workspace almashtirish
 */

import { NextRequest } from "next/server"
import { cookies } from "next/headers"
import crypto from "crypto"
import type { WorkspaceStructureMode } from "@prisma/client"

import { prisma } from "../db"
import { logger } from "../logger"
import {
  createRedisSession,
  getRedisSession,
  deleteRedisSession,
  deleteAllUserSessions,
  createRefreshTokenRedis,
  validateRefreshToken,
  deleteRefreshToken,
  deleteRefreshTokenByRawToken,
  deleteAllUserRefreshTokens,
  deleteOtherUserSessions,
  deleteOtherUserRefreshTokens,
  updateSessionWorkspace,
  needsSessionRotation,
  rotateSession,
  CachedSession,
  SESSION_TTL_SECONDS,
} from "./redis-session"
import { cachedToAuthContext } from "./session-mapping"
import {
  extractRequestContext,
  isRequestContextCompatible,
  type RequestContext,
} from "./request-context"
import { SESSION_COOKIE_NAME, REFRESH_COOKIE_NAME, shouldUseSecureCookies } from "./cookies"
import { authMembershipSelect } from "./workspace-membership-select"
import { isDatabaseConfigurationError, isDatabaseConnectionError } from "@/lib/shared/error-presentation"
import { Role, type WorkspaceRole } from "@/lib/shared/workspace-role"

interface AuthUser {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: Date
}

interface AuthWorkspace {
  id: string
  name: string
  hasBranches: boolean
  structureMode: WorkspaceStructureMode
  autoAssignLeads: boolean
  createdAt: Date
}

interface AuthMembership {
  workspaceId: string
  userId: string
  role: WorkspaceRole
  branchId: string | null
  departmentId: string | null
  orgUnitId?: string | null
  customRoleId?: string | null
  customRoleName?: string | null
}

interface AuthSession {
  id: string
  userId: string
  workspaceId: string | null
  ipAddress: string
  userAgent: string
  expiresAt: Date
}

interface DbSessionWorkspaceRow {
  id: string
  name: string
  hasBranches: boolean
  structureMode: WorkspaceStructureMode
  autoAssignLeads: boolean
  createdAt: Date
}

interface DbSessionCustomRoleRow {
  id: string
  name: string
}

interface DbSessionMembershipRow {
  workspaceId: string
  userId: string
  role: WorkspaceRole
  branchId: string | null
  departmentId: string | null
  orgUnitId?: string | null
  customRoleId: string | null
  customRole: DbSessionCustomRoleRow | null
  workspace: DbSessionWorkspaceRow
}

interface DbSessionUserRow {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: Date
  memberships: DbSessionMembershipRow[]
}

interface DbSessionRow {
  id: string
  userId: string
  workspaceId: string | null
  ipAddress: string | null
  userAgent: string | null
  expiresAt: Date
  user: DbSessionUserRow
}

export interface AuthContext {
  session: AuthSession
  user: AuthUser
  workspace: AuthWorkspace | null
  membership: AuthMembership | null
}

interface CreateSessionOptions {
  invalidateExisting?: boolean
  /** "Meni eslab qol" belgilanmagan: sessiya cookie'si brauzer yopilganda o'chadi */
  browserSession?: boolean
}

interface SessionUserCacheInfo {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: string
}

interface SessionWorkspaceCacheInfo {
  id: string
  name: string
  hasBranches: boolean
  structureMode: WorkspaceStructureMode
  autoAssignLeads: boolean
  createdAt: string
}

interface SessionMembershipCacheInfo {
  workspaceId: string
  userId: string
  role: WorkspaceRole
  branchId: string | null
  departmentId: string | null
  orgUnitId: string | null
  customRoleId: string | null
  customRoleName: string | null
}

interface PersistedSessionInput {
  sessionId: string
  userId: string
  workspaceId: string | null
  ipAddress: string
  userAgent: string
  createdAt: Date
  expiresAt: Date
  user: SessionUserCacheInfo
  workspace: SessionWorkspaceCacheInfo | null
  membership: SessionMembershipCacheInfo | null
  browserSession?: boolean
}

const LEGACY_RESERVED_ROLE_NAMES = new Set(["agent", "manager", "member", "custom"])
const REDIS_SESSION_OP_TIMEOUT_MS = Number(
  process.env.REDIS_SESSION_OP_TIMEOUT_MS || (process.env.NODE_ENV === "production" ? "2000" : "300")
)
const REDIS_SESSION_FAILURE_BACKOFF_MS = Number(
  process.env.REDIS_SESSION_FAILURE_BACKOFF_MS || (process.env.NODE_ENV === "production" ? "1000" : "5000")
)
const REDIS_SESSION_ID_REGEX = /^[a-f0-9]{64}$/i
const DB_AUTH_FALLBACK_CACHE_TTL_MS = Number(
  process.env.DB_AUTH_FALLBACK_CACHE_TTL_MS || (process.env.NODE_ENV === "production" ? "1000" : "250")
)
const SESSION_MEMBERSHIP_SYNC_TTL_MS = Number(
  process.env.SESSION_MEMBERSHIP_SYNC_TTL_MS || (process.env.NODE_ENV === "production" ? "60000" : "5000")
)
let redisSessionUnavailableUntilMs = 0
const pendingDbAuthLookups = new Map<string, Promise<AuthContext | null>>()
const dbAuthFallbackCache = new Map<string, { value: AuthContext | null; expiresAtMs: number }>()
const membershipSyncCache = new Map<string, number>()
const pendingMembershipSyncs = new Map<string, Promise<CachedSession | null>>()

function resolveRedisSessionStoreEnabled(): boolean {
  if (process.env.REDIS_SESSIONS_ENABLED === "false") {
    return false
  }

  if (process.env.REDIS_SESSIONS_ENABLED === "true") {
    return true
  }

  return process.env.NODE_ENV === "production" || process.env.ENABLE_DEV_REDIS_SESSIONS === "true"
}

const REDIS_SESSION_STORE_ENABLED = resolveRedisSessionStoreEnabled()

function sanitizeCustomRoleName(name?: string | null): string | null {
  const normalized = (name ?? "").trim()
  if (!normalized) return null
  if (LEGACY_RESERVED_ROLE_NAMES.has(normalized.toLowerCase())) return null
  return normalized
}

function getDisplayRole(role: WorkspaceRole, customRoleName?: string | null): string | undefined {
  if (role === Role.admin) return "admin"
  return sanitizeCustomRoleName(customRoleName) ?? undefined
}

function isRedisBackedSessionId(sessionId: string): boolean {
  return REDIS_SESSION_ID_REGEX.test(sessionId)
}

function canUseRedisSessionStore(): boolean {
  return REDIS_SESSION_STORE_ENABLED && Date.now() >= redisSessionUnavailableUntilMs
}

function pauseRedisSessionStore(): void {
  redisSessionUnavailableUntilMs = Date.now() + REDIS_SESSION_FAILURE_BACKOFF_MS
}

async function withOperationTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  operationName: string
): Promise<T> {
  let timeoutHandle: NodeJS.Timeout | null = null

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error(`${operationName}_timeout`))
    }, timeoutMs)
  })

  try {
    return await Promise.race([operation, timeoutPromise])
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

async function getDbAuthBySessionId(
  sessionId: string,
  requestContext?: RequestContext | null
): Promise<AuthContext | null> {
  try {
    const dbSession = (await prisma.session.findUnique({
      where: { id: sessionId },
      include: {
        user: {
          include: {
            memberships: {
              select: authMembershipSelect,
              orderBy: { createdAt: "asc" },
            },
          },
        },
      },
    })) as DbSessionRow | null

    if (!dbSession) return null

    if (dbSession.expiresAt < new Date()) {
      await prisma.session.deleteMany({ where: { id: sessionId } })
      return null
    }

    const membership = dbSession.workspaceId
      ? dbSession.user.memberships.find((m: DbSessionMembershipRow) => m.workspaceId === dbSession.workspaceId) ?? null
      : (dbSession.user.memberships[0] ?? null)

    if (dbSession.workspaceId && !membership) {
      logger.warn(
        { sessionId, workspaceId: dbSession.workspaceId, userId: dbSession.userId },
        "[Session] DB session membership not found, invalidating"
      )
      await prisma.session.deleteMany({ where: { id: sessionId } })
      return null
    }

    const workspace = membership?.workspace ?? null
    const cleanedCustomRoleName = sanitizeCustomRoleName(membership?.customRole?.name ?? null)

    const authContext: AuthContext = {
      session: {
        id: dbSession.id,
        userId: dbSession.userId,
        workspaceId: dbSession.workspaceId,
        ipAddress: dbSession.ipAddress ?? "unknown",
        userAgent: dbSession.userAgent ?? "unknown",
        expiresAt: dbSession.expiresAt,
      },
      user: {
        id: dbSession.user.id,
        email: dbSession.user.email,
        name: dbSession.user.name,
        avatarUrl: dbSession.user.avatarUrl,
        isAdmin: dbSession.user.isAdmin,
        createdAt: dbSession.user.createdAt,
      },
      workspace: workspace
        ? {
            id: workspace.id,
            name: workspace.name,
            hasBranches: workspace.hasBranches,
            structureMode: workspace.structureMode,
            autoAssignLeads: workspace.autoAssignLeads,
            createdAt: workspace.createdAt,
          }
        : null,
      membership: membership
        ? {
            workspaceId: membership.workspaceId,
            userId: membership.userId,
            role: membership.role,
            branchId: membership.branchId,
            departmentId: membership.departmentId,
            orgUnitId: membership.orgUnitId ?? null,
            customRoleId: membership.customRoleId ?? null,
            customRoleName: cleanedCustomRoleName,
          }
        : null,
    }

    if (requestContext) {
      const isContextValid = isRequestContextCompatible(
        {
          ipAddress: authContext.session.ipAddress,
          userAgent: authContext.session.userAgent,
        },
        requestContext
      )

      if (!isContextValid) {
        logger.warn(
          {
            sessionId,
            userId: authContext.user.id,
            workspaceId: authContext.session.workspaceId,
          },
          "[Session Security] DB session invalidated after context mismatch"
        )
        await prisma.session.deleteMany({ where: { id: sessionId } })
        return null
      }
    }

    return authContext
  } catch (error) {
    if (
      error instanceof Error &&
      (isDatabaseConnectionError(error) || isDatabaseConfigurationError(error))
    ) {
      logger.error({ err: error, sessionId }, "[Session] Database unavailable during session lookup")
    }

    // null qaytarilmaydi: baza uzilishi "sessiya yo'q" deb tushunilsa, cookie va "eslab qolish" tokeni o'chib ketadi
    throw error
  }
}

function getDbAuthLookupKey(sessionId: string, requestContext?: RequestContext | null): string {
  if (!requestContext) return sessionId
  return `${sessionId}:${requestContext.ipAddress}:${requestContext.userAgent}`
}

/** Sessiya Redis'da bo'lmasa, foydalanuvchi yoki ish maydoni saqlangach eski nusxa qaytmasligi uchun chaqiriladi. */
export function deleteDbAuthFallbackCache(sessionId: string): void {
  for (const key of dbAuthFallbackCache.keys()) {
    if (key === sessionId || key.startsWith(`${sessionId}:`)) {
      dbAuthFallbackCache.delete(key)
    }
  }
}

async function getDbAuthBySessionIdSingleFlight(
  sessionId: string,
  requestContext?: RequestContext | null
): Promise<AuthContext | null> {
  const key = getDbAuthLookupKey(sessionId, requestContext)
  const cached = dbAuthFallbackCache.get(key)
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.value
  }
  dbAuthFallbackCache.delete(key)

  const pending = pendingDbAuthLookups.get(key)
  if (pending) return pending

  const lookup = getDbAuthBySessionId(sessionId, requestContext)
    .then((value) => {
      dbAuthFallbackCache.set(key, {
        value,
        expiresAtMs: Date.now() + DB_AUTH_FALLBACK_CACHE_TTL_MS,
      })
      if (dbAuthFallbackCache.size > 1000) {
        const now = Date.now()
        for (const [cacheKey, entry] of dbAuthFallbackCache.entries()) {
          if (entry.expiresAtMs <= now || dbAuthFallbackCache.size > 900) {
            dbAuthFallbackCache.delete(cacheKey)
          }
        }
      }
      return value
    })
    .finally(() => {
      pendingDbAuthLookups.delete(key)
    })

  pendingDbAuthLookups.set(key, lookup)
  return lookup
}

async function syncCachedMembership(
  sessionId: string,
  cached: CachedSession
): Promise<CachedSession | null> {
  const syncAllowedAt = membershipSyncCache.get(sessionId) ?? 0
  if (syncAllowedAt > Date.now()) return cached

  const pending = pendingMembershipSyncs.get(sessionId)
  if (pending) return pending

  const sync = syncCachedMembershipFromDb(sessionId, cached).finally(() => {
    pendingMembershipSyncs.delete(sessionId)
  })
  pendingMembershipSyncs.set(sessionId, sync)
  return sync
}

async function syncCachedMembershipFromDb(
  sessionId: string,
  cached: CachedSession
): Promise<CachedSession | null> {
  const workspaceId = cached.session.workspaceId

  try {
    // Ish maydonisiz sessiya: foydalanuvchi keyin taklif qilingan bo'lsa, DB sessiyadagi kabi birinchisi olinadi
    const [dbSession, membership] = await Promise.all([
      // Bekor qilingan sessiya Redis'da qolib ketgan bo'lishi mumkin (o'chirish xato bergan): yakuniy manba — baza
      prisma.session.findUnique({ where: { id: sessionId }, select: { id: true } }),
      workspaceId
        ? prisma.workspaceMember.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId,
                userId: cached.user.id,
              },
            },
            select: authMembershipSelect,
          })
        : prisma.workspaceMember.findFirst({
            where: { userId: cached.user.id },
            select: authMembershipSelect,
            orderBy: { createdAt: "asc" },
          }),
    ])

    if (!dbSession) {
      logger.info({ sessionId, userId: cached.user.id }, "[Session] Session was revoked, removing it from the cache")
      await deleteSession(sessionId)
      return null
    }

    if (!membership && !workspaceId) return cached

    if (!membership) {
      logger.info(
        { sessionId, workspaceId, userId: cached.user.id },
        "[Session] Membership not found, invalidating session"
      )
      await deleteSession(sessionId)
      return null
    }

    const cleanedCustomRoleName = sanitizeCustomRoleName(membership.customRole?.name ?? null)
    const workspaceInfo = {
      id: membership.workspace.id,
      name: membership.workspace.name,
      hasBranches: membership.workspace.hasBranches,
      structureMode: membership.workspace.structureMode,
      autoAssignLeads: membership.workspace.autoAssignLeads ?? false,
      createdAt: membership.workspace.createdAt.toISOString(),
    }
    const membershipInfo = {
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role,
      branchId: membership.branchId,
      departmentId: membership.departmentId,
      orgUnitId: membership.orgUnitId ?? null,
      customRoleId: membership.customRoleId,
      customRoleName: cleanedCustomRoleName,
    }

    const cachedRoleName = sanitizeCustomRoleName(cached.membership?.customRoleName ?? null)
    const shouldRefreshCache =
      !cached.workspace ||
      !cached.membership ||
      cached.workspace.id !== workspaceInfo.id ||
      cached.workspace.name !== workspaceInfo.name ||
      cached.workspace.hasBranches !== workspaceInfo.hasBranches ||
      cached.workspace.structureMode !== workspaceInfo.structureMode ||
      (cached.workspace.autoAssignLeads ?? false) !== workspaceInfo.autoAssignLeads ||
      cached.membership.workspaceId !== membershipInfo.workspaceId ||
      cached.membership.userId !== membershipInfo.userId ||
      cached.membership.role !== membershipInfo.role ||
      (cached.membership.branchId ?? null) !== (membershipInfo.branchId ?? null) ||
      (cached.membership.departmentId ?? null) !== (membershipInfo.departmentId ?? null) ||
      (cached.membership.orgUnitId ?? null) !== (membershipInfo.orgUnitId ?? null) ||
      (cached.membership.customRoleId ?? null) !== (membershipInfo.customRoleId ?? null) ||
      cachedRoleName !== membershipInfo.customRoleName

    if (!shouldRefreshCache) {
      membershipSyncCache.set(sessionId, Date.now() + SESSION_MEMBERSHIP_SYNC_TTL_MS)
      return cached
    }

    const cacheUpdated = await updateSessionWorkspace(sessionId, workspaceInfo, membershipInfo).catch(
      (error: unknown) => {
        logger.warn({ err: error, sessionId }, "[Session] Failed to cache the refreshed membership")
        return false
      }
    )
    // Redis'ga yozilmagan bo'lsa keyingi so'rov ham bazadan tekshiriladi, eski rol keshdan qaytmaydi
    if (cacheUpdated) {
      membershipSyncCache.set(sessionId, Date.now() + SESSION_MEMBERSHIP_SYNC_TTL_MS)
    }
    return {
      ...cached,
      session: {
        ...cached.session,
        workspaceId: workspaceInfo.id,
      },
      workspace: workspaceInfo,
      membership: membershipInfo,
    }
  } catch (error) {
    logger.warn(
      { err: error, sessionId, workspaceId, userId: cached.user.id },
      "[Session] Failed to sync cached membership"
    )
    membershipSyncCache.set(sessionId, Date.now() + Math.min(SESSION_MEMBERSHIP_SYNC_TTL_MS, 10_000))
    return cached
  }
}

async function persistSession(
  input: PersistedSessionInput
): Promise<{ id: string; expiresAt: Date }> {
  await prisma.session.create({
    data: {
      id: input.sessionId,
      userId: input.userId,
      workspaceId: input.workspaceId,
      expiresAt: input.expiresAt,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      createdAt: input.createdAt,
    },
    select: { id: true },
  })

  if (!canUseRedisSessionStore()) {
    return {
      id: input.sessionId,
      expiresAt: input.expiresAt,
    }
  }

  try {
    await withOperationTimeout(
      createRedisSession(
        input.userId,
        input.workspaceId,
        input.user,
        input.workspace,
        input.membership,
        input.ipAddress,
        input.userAgent,
        {
          sessionId: input.sessionId,
          createdAt: input.createdAt,
          expiresAt: input.expiresAt,
          browserSession: input.browserSession,
        }
      ),
      REDIS_SESSION_OP_TIMEOUT_MS,
      "create_redis_session"
    )
  } catch (error) {
    pauseRedisSessionStore()
    logger.warn({ err: error, userId: input.userId, sessionId: input.sessionId }, "[Session] Redis cache unavailable, DB shadow session remains primary")
  }

  return {
    id: input.sessionId,
    expiresAt: input.expiresAt,
  }
}

export async function getSession() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!sessionId) return null

  if (isRedisBackedSessionId(sessionId) && canUseRedisSessionStore()) {
    try {
      const cached = await withOperationTimeout(
        getRedisSession(sessionId),
        REDIS_SESSION_OP_TIMEOUT_MS,
        "get_redis_session"
      )
      if (cached) {
        return {
          id: cached.user.id,
          email: cached.user.email,
          name: cached.user.name,
          avatarUrl: cached.user.avatarUrl,
          isAdmin: cached.user.isAdmin,
        }
      }
    } catch (error) {
      pauseRedisSessionStore()
      logger.warn({ err: error, sessionId }, "[Session] Redis getSession failed, trying DB fallback")
    }
  }

  const dbAuth = await getDbAuthBySessionIdSingleFlight(sessionId)
  if (!dbAuth) return null

  return {
    id: dbAuth.user.id,
    email: dbAuth.user.email,
    name: dbAuth.user.name,
    avatarUrl: dbAuth.user.avatarUrl,
    isAdmin: dbAuth.user.isAdmin,
  }
}

export async function getAuthBySessionId(
  sessionId: string,
  requestContext?: RequestContext | null
): Promise<AuthContext | null> {
  if (isRedisBackedSessionId(sessionId) && canUseRedisSessionStore()) {
    try {
      const cached = await withOperationTimeout(
        getRedisSession(sessionId),
        REDIS_SESSION_OP_TIMEOUT_MS,
        "get_auth_by_session_id_redis"
      )
      if (cached) {
        // Rotate qilingan eski ID (grace alias) bo'lsa, cached yangi sessiyani ko'rsatadi.
        const liveSessionId = cached.session.id || sessionId
        const syncedCached = await syncCachedMembership(liveSessionId, cached)
        if (!syncedCached) return null
        if (
          requestContext &&
          !isRequestContextCompatible(
            {
              ipAddress: syncedCached.session.ipAddress,
              userAgent: syncedCached.session.userAgent,
            },
            requestContext
          )
        ) {
          logger.warn({ sessionId }, "[Session Security] Cached session invalidated after context mismatch")
          await deleteSession(liveSessionId)
          if (liveSessionId !== sessionId) await deleteSession(sessionId)
          return null
        }
        return cachedToAuthContext(syncedCached)
      }
    } catch (error) {
      pauseRedisSessionStore()
      logger.warn({ err: error, sessionId }, "[Session] Redis lookup failed in getAuthBySessionId, trying DB fallback")
    }
  }

  return getDbAuthBySessionIdSingleFlight(sessionId, requestContext)
}

export async function createSession(
  userId: string,
  workspaceId: string | null,
  req?: NextRequest,
  options: CreateSessionOptions = {}
) {
  const { invalidateExisting = true, browserSession } = options

  const { ipAddress, userAgent } = extractRequestContext(req)

  if (invalidateExisting) {
    void deleteAllUserSessions(userId).catch((error: unknown) => {
      logger.warn({ err: error, userId }, "[Session] Failed to invalidate Redis sessions")
    })
    void deleteAllUserRefreshTokens(userId).catch((error: unknown) => {
      logger.warn({ err: error, userId }, "[Session] Failed to invalidate Redis refresh tokens")
    })

    try {
      await prisma.session.deleteMany({ where: { userId } })
    } catch (error) {
      logger.warn(
        { err: error, userId },
        "[Session] Failed to invalidate DB sessions, continuing with primary session store"
      )
    }

    logger.info({ userId }, "[Session Security] Invalidated existing sessions for user")
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
    memberships: {
      where: workspaceId ? { workspaceId } : undefined,
      select: authMembershipSelect,
      orderBy: { createdAt: "asc" },
      take: 1,
    },
  },
  })

  if (!user) {
    throw new Error("User not found")
  }

  const membership = user.memberships[0] || null
  const workspace = membership?.workspace || null

  const userInfo = {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    isAdmin: user.isAdmin,
    createdAt: user.createdAt.toISOString(),
  }

  const workspaceInfo = workspace ? {
    id: workspace.id,
    name: workspace.name,
    hasBranches: workspace.hasBranches,
    structureMode: workspace.structureMode,
    autoAssignLeads: workspace.autoAssignLeads,
    createdAt: workspace.createdAt.toISOString(),
  } : null

  const cleanedCustomRoleName = sanitizeCustomRoleName(membership?.customRole?.name ?? null)
  const membershipInfo = membership ? {
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    branchId: membership.branchId,
    departmentId: membership.departmentId,
    orgUnitId: membership.orgUnitId ?? null,
    customRoleId: membership.customRoleId,
    customRoleName: cleanedCustomRoleName,
  } : null

  const createdAt = new Date()
  const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_SECONDS * 1000)
  const sessionId = crypto.randomBytes(32).toString("hex")
  const sessionData = await persistSession({
    sessionId,
    userId,
    workspaceId,
    ipAddress,
    userAgent,
    createdAt,
    expiresAt,
    user: userInfo,
    workspace: workspaceInfo,
    membership: membershipInfo,
    browserSession,
  })

  return {
    session: {
      id: sessionData.id,
      expiresAt: sessionData.expiresAt,
    },
    ipAddress,
    userAgent,
  }
}

export async function createRefreshToken(userId: string, req?: NextRequest) {
  const { ipAddress, userAgent } = extractRequestContext(req)

  return createRefreshTokenRedis(userId, ipAddress, userAgent)
}

export async function revokeRefreshTokenValue(refreshToken?: string | null): Promise<void> {
  if (!refreshToken) return
  await deleteRefreshTokenByRawToken(refreshToken)
}

export async function deleteSession(sessionId: string) {
  membershipSyncCache.delete(sessionId)
  deleteDbAuthFallbackCache(sessionId)
  await Promise.allSettled([
    deleteRedisSession(sessionId),
    prisma.session.deleteMany({ where: { id: sessionId } }),
  ])
}

/**
 * Bekor qilish natijalarini kuzatadi va shu jarayondagi keshlarni tozalaydi: Redis o'chirishda xato
 * bersa ham keyingi so'rov sessiyani bazadan tekshiradi.
 */
async function settleSessionRevocation(
  userId: string,
  operations: Promise<unknown>[],
  keepSessionId?: string
): Promise<void> {
  for (const result of await Promise.allSettled(operations)) {
    if (result.status === "rejected") {
      logger.error({ err: result.reason, userId }, "[Session] Failed to revoke user sessions")
    }
  }

  membershipSyncCache.clear()
  for (const [key, entry] of dbAuthFallbackCache) {
    if (entry.value?.user.id === userId && !(keepSessionId && key.startsWith(keepSessionId))) {
      dbAuthFallbackCache.delete(key)
    }
  }
}

export async function invalidateAllUserSessions(userId: string): Promise<void> {
  await settleSessionRevocation(userId, [
    deleteAllUserSessions(userId),
    deleteAllUserRefreshTokens(userId),
    prisma.session.deleteMany({ where: { userId } }),
  ])
}

/**
 * Joriy sessiyadan tashqari barcha sessiyalarni (Redis + DB) va refresh tokenlarni bekor qiladi.
 * `keepRefreshToken` — joriy qurilmaning (cookie'dagi) refresh tokeni, u saqlab qolinadi.
 */
export async function invalidateOtherUserSessions(
  userId: string,
  currentSessionId: string,
  options: { keepRefreshToken?: string | null } = {}
): Promise<void> {
  await settleSessionRevocation(
    userId,
    [
      deleteOtherUserSessions(userId, currentSessionId),
      deleteOtherUserRefreshTokens(userId, options.keepRefreshToken ?? null),
      prisma.session.deleteMany({ where: { userId, id: { not: currentSessionId } } }),
    ],
    currentSessionId
  )
}

function setSessionCookieFromServerContext(
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  req: NextRequest,
  session: CachedSession["session"]
): void {
  cookieStore.set(SESSION_COOKIE_NAME, session.id, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: "strict",
    path: "/",
    expires: session.browserSession ? undefined : new Date(session.expiresAt),
  })
}

function validateSessionContext(cached: CachedSession, req: NextRequest): { valid: boolean; reason?: string } {
  const currentContext = extractRequestContext(req)

  if (
    !isRequestContextCompatible(
      {
        ipAddress: cached.session.ipAddress,
        userAgent: cached.session.userAgent,
      },
      currentContext
    )
  ) {
    logger.warn(
      {
        sessionId: cached.session.id,
        oldIP: cached.session.ipAddress,
        newIP: currentContext.ipAddress,
      },
      "[Session Security] Suspicious context change"
    )
    return { valid: false, reason: "context_changed" }
  }

  return { valid: true }
}

export async function getAuth(req: NextRequest): Promise<AuthContext | null> {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value

  if (sessionId) {
    if (isRedisBackedSessionId(sessionId) && canUseRedisSessionStore()) {
      try {
        const cached = await withOperationTimeout(
          getRedisSession(sessionId),
          REDIS_SESSION_OP_TIMEOUT_MS,
          "get_auth_redis_session"
        )
        if (cached) {
          // Agar cookie'dagi ID yaqinda rotate qilingan bo'lsa (grace alias), getRedisSession
          // yangi sessiyani qaytaradi — barcha keyingi amallar jonli ID bilan bajariladi.
          const liveSessionId = cached.session.id || sessionId
          const isRotatedAlias = liveSessionId !== sessionId

          const syncedCached = await syncCachedMembership(liveSessionId, cached)
          if (!syncedCached) {
            return null
          }

          const contextCheck = validateSessionContext(syncedCached, req)
          if (!contextCheck.valid) {
            logger.warn({ sessionId, reason: contextCheck.reason }, "[Session Security] Session invalidated")
            await deleteSession(liveSessionId)
            if (isRotatedAlias) await deleteSession(sessionId)
            return null
          }

          if (isRotatedAlias) {
            // Parallel so'rov yangi cookie'ni olmagan bo'lishi mumkin — uni qayta yuboramiz.
            try {
              const cookieStore = await cookies()
              setSessionCookieFromServerContext(cookieStore, req, syncedCached.session)
            } catch (error) {
              logger.warn({ err: error, userId: syncedCached.session.userId }, "Failed to refresh rotated session cookie")
            }
          } else if (needsSessionRotation(syncedCached)) {
            const rotated = await rotateSession(sessionId)
            if (rotated) {
              try {
                const cookieStore = await cookies()
                setSessionCookieFromServerContext(cookieStore, req, rotated.session.session)
              } catch (error) {
                logger.warn({ err: error, userId: rotated.session.session.userId }, "Failed to set rotated session cookie")
              }
              return cachedToAuthContext(rotated.session)
            }
          }
          return cachedToAuthContext(syncedCached)
        }
      } catch (error) {
        pauseRedisSessionStore()
        logger.warn({ err: error, sessionId }, "[Session] Redis auth lookup failed, trying DB fallback")
      }
    }

    const dbAuth = await getDbAuthBySessionIdSingleFlight(sessionId, extractRequestContext(req))
    if (dbAuth) {
      return dbAuth
    }
  }

  const shouldCheckRefresh = !sessionId || req.cookies.get(REFRESH_COOKIE_NAME)?.value
  if (!shouldCheckRefresh) {
    return null
  }

  const refreshToken = req.cookies.get(REFRESH_COOKIE_NAME)?.value
  if (!refreshToken) {
    return null
  }

  const refreshData = await validateRefreshToken(refreshToken, extractRequestContext(req))
  if (!refreshData) {
    return null
  }

  const user = await prisma.user.findUnique({
    where: { id: refreshData.userId },
    include: {
    memberships: {
        select: authMembershipSelect,
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  })

  // Token faqat baza javob bergach o'chiriladi, aks holda uzilish paytida kirish butunlay yo'qoladi
  await deleteRefreshToken(refreshData.tokenHash, refreshData.userId)

  if (!user) {
    return null
  }

  const membership = user.memberships[0] || null
  const workspace = membership?.workspace || null

  const { ipAddress, userAgent } = extractRequestContext(req)

  const userInfo = {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    isAdmin: user.isAdmin,
    createdAt: user.createdAt.toISOString(),
  }

  const workspaceInfo = workspace ? {
    id: workspace.id,
    name: workspace.name,
    hasBranches: workspace.hasBranches,
    structureMode: workspace.structureMode,
    autoAssignLeads: workspace.autoAssignLeads,
    createdAt: workspace.createdAt.toISOString(),
  } : null

  const cleanedCustomRoleName = sanitizeCustomRoleName(membership?.customRole?.name ?? null)
  const membershipInfo = membership ? {
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    branchId: membership.branchId,
    departmentId: membership.departmentId,
    orgUnitId: membership.orgUnitId ?? null,
    customRoleId: membership.customRoleId,
    customRoleName: cleanedCustomRoleName,
  } : null

  const createdAt = new Date()
  const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_SECONDS * 1000)
  const refreshedSessionId = crypto.randomBytes(32).toString("hex")
  const sessionData = await persistSession({
    sessionId: refreshedSessionId,
    userId: user.id,
    workspaceId: workspace?.id || null,
    ipAddress,
    userAgent,
    createdAt,
    expiresAt,
    user: userInfo,
    workspace: workspaceInfo,
    membership: membershipInfo,
  })

  try {
    const cookieStore = await cookies()
    cookieStore.set(SESSION_COOKIE_NAME, sessionData.id, {
      httpOnly: true,
      secure: shouldUseSecureCookies(req),
      sameSite: "strict",
      path: "/",
      expires: new Date(sessionData.expiresAt),
    })
  } catch (error) {
    logger.warn({ err: error, userId: user.id }, "Failed to set refresh session cookie")
  }

  const authContext: AuthContext = {
    session: {
      id: sessionData.id,
      userId: user.id,
      workspaceId: workspace?.id || null,
      ipAddress,
      userAgent,
      expiresAt: new Date(sessionData.expiresAt),
    },
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      isAdmin: user.isAdmin,
      createdAt: user.createdAt,
    },
    workspace: workspace ? {
      id: workspace.id,
      name: workspace.name,
      hasBranches: workspace.hasBranches,
      structureMode: workspace.structureMode,
      autoAssignLeads: workspace.autoAssignLeads,
      createdAt: workspace.createdAt,
    } : null,
    membership: membership ? {
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role,
      branchId: membership.branchId,
      departmentId: membership.departmentId,
      orgUnitId: membership.orgUnitId ?? null,
      customRoleId: membership.customRoleId,
      customRoleName: cleanedCustomRoleName,
    } : null,
  }

  return authContext
}

export async function switchWorkspace(sessionId: string, workspaceId: string, userId: string): Promise<boolean> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: authMembershipSelect,
  })

  if (!membership) {
    return false
  }

  const workspaceInfo = {
    id: membership.workspace.id,
    name: membership.workspace.name,
    hasBranches: membership.workspace.hasBranches,
    structureMode: membership.workspace.structureMode,
    autoAssignLeads: membership.workspace.autoAssignLeads,
    createdAt: membership.workspace.createdAt.toISOString(),
  }

  const cleanedCustomRoleName = sanitizeCustomRoleName(membership.customRole?.name ?? null)
  const membershipInfo = {
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    branchId: membership.branchId,
    departmentId: membership.departmentId,
    orgUnitId: membership.orgUnitId ?? null,
    customRoleId: membership.customRoleId,
    customRoleName: cleanedCustomRoleName,
  }

  let updatedRedis = false
  try {
    updatedRedis = await updateSessionWorkspace(sessionId, workspaceInfo, membershipInfo)
  } catch (error) {
    logger.warn({ err: error, sessionId, userId }, "[Session] Redis workspace switch failed, trying DB fallback")
  }

  const updated = await prisma.session.updateMany({
    where: { id: sessionId, userId },
    data: { workspaceId },
  })

  deleteDbAuthFallbackCache(sessionId)

  return updatedRedis || updated.count > 0
}

export function sanitizeAuth(auth: AuthContext) {
  const cleanedCustomRoleName = sanitizeCustomRoleName(auth.membership?.customRoleName ?? null)

  return {
    user: {
      id: auth.user.id,
      email: auth.user.email,
      name: auth.user.name,
      avatarUrl: auth.user.avatarUrl,
      isAdmin: auth.user.isAdmin,
      createdAt: auth.user.createdAt,
    },
    workspace: auth.workspace ? {
      id: auth.workspace.id,
      name: auth.workspace.name,
      hasBranches: auth.workspace.hasBranches,
      structureMode: auth.workspace.structureMode,
      autoAssignLeads: auth.workspace.autoAssignLeads,
      createdAt: auth.workspace.createdAt,
    } : null,
    membership: auth.membership ? {
      workspaceId: auth.membership.workspaceId,
      role: auth.membership.role,
      userId: auth.membership.userId,
      branchId: auth.membership.branchId,
      departmentId: auth.membership.departmentId,
      orgUnitId: auth.membership.orgUnitId ?? null,
      customRoleId: auth.membership.customRoleId,
      customRoleName: cleanedCustomRoleName,
      displayRole: getDisplayRole(auth.membership.role, cleanedCustomRoleName),
    } : null,
  }
}

export const ROLE_RANK: Record<WorkspaceRole, number> = {
  custom: 1,
  admin: 2,
} as const

export const getAuthSession = getSession
