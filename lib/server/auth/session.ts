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

import { Role } from "@prisma/client"
import { NextRequest } from "next/server"
import { cookies } from "next/headers"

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
  deleteAllUserRefreshTokens,
  updateSessionWorkspace,
  needsSessionRotation,
  rotateSession,
  CachedSession,
} from "./redis-session"
import { SESSION_COOKIE_NAME, REFRESH_COOKIE_NAME } from "./cookies"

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
  autoAssignLeads: boolean
  createdAt: Date
}

interface AuthMembership {
  workspaceId: string
  userId: string
  role: Role
  branchId: string | null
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

export interface AuthContext {
  session: AuthSession
  user: AuthUser
  workspace: AuthWorkspace | null
  membership: AuthMembership | null
}

interface CreateSessionOptions {
  invalidateExisting?: boolean
  maxConcurrentSessions?: number
}

const LEGACY_RESERVED_ROLE_NAMES = new Set(["agent", "manager", "member", "custom"])

function sanitizeCustomRoleName(name?: string | null): string | null {
  const normalized = (name ?? "").trim()
  if (!normalized) return null
  if (LEGACY_RESERVED_ROLE_NAMES.has(normalized.toLowerCase())) return null
  return normalized
}

function getDisplayRole(role: Role, customRoleName?: string | null): string | undefined {
  if (role === Role.admin) return "admin"
  return sanitizeCustomRoleName(customRoleName) ?? undefined
}

function cachedToAuthContext(cached: CachedSession): AuthContext {
  return {
    session: {
      id: cached.session.id,
      userId: cached.session.userId,
      workspaceId: cached.session.workspaceId,
      ipAddress: cached.session.ipAddress,
      userAgent: cached.session.userAgent,
      expiresAt: new Date(cached.session.expiresAt),
    },
    user: {
      id: cached.user.id,
      email: cached.user.email,
      name: cached.user.name,
      avatarUrl: cached.user.avatarUrl,
      isAdmin: cached.user.isAdmin,
      createdAt: new Date(),
    },
    workspace: cached.workspace ? {
      id: cached.workspace.id,
      name: cached.workspace.name,
      hasBranches: cached.workspace.hasBranches,
      autoAssignLeads: cached.workspace.autoAssignLeads ?? false,
      createdAt: new Date(),
    } : null,
    membership: cached.membership ? {
      workspaceId: cached.membership.workspaceId,
      userId: cached.membership.userId,
      role: cached.membership.role as Role,
      branchId: cached.membership.branchId,
      customRoleId: cached.membership.customRoleId ?? null,
      customRoleName: sanitizeCustomRoleName(cached.membership.customRoleName ?? null),
    } : null,
  }
}

async function syncCachedMembership(
  sessionId: string,
  cached: CachedSession
): Promise<CachedSession | null> {
  const workspaceId = cached.session.workspaceId
  if (!workspaceId) return cached

  try {
    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: cached.user.id,
        },
      },
      include: {
        workspace: true,
        customRole: {
          select: { id: true, name: true },
        },
      },
    })

    if (!membership) {
      logger.info(
        { sessionId, workspaceId, userId: cached.user.id },
        "[Session] Membership not found, invalidating session"
      )
      await deleteRedisSession(sessionId)
      return null
    }

    const cleanedCustomRoleName = sanitizeCustomRoleName(membership.customRole?.name ?? null)
    const workspaceInfo = {
      id: membership.workspace.id,
      name: membership.workspace.name,
      hasBranches: membership.workspace.hasBranches,
      autoAssignLeads: membership.workspace.autoAssignLeads ?? false,
    }
    const membershipInfo = {
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role,
      branchId: membership.branchId,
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
      (cached.workspace.autoAssignLeads ?? false) !== workspaceInfo.autoAssignLeads ||
      cached.membership.workspaceId !== membershipInfo.workspaceId ||
      cached.membership.userId !== membershipInfo.userId ||
      cached.membership.role !== membershipInfo.role ||
      (cached.membership.branchId ?? null) !== (membershipInfo.branchId ?? null) ||
      (cached.membership.customRoleId ?? null) !== (membershipInfo.customRoleId ?? null) ||
      cachedRoleName !== membershipInfo.customRoleName

    if (!shouldRefreshCache) {
      return cached
    }

    await updateSessionWorkspace(sessionId, workspaceInfo, membershipInfo)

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
    return cached
  }
}

export async function getSession() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!sessionId) return null

  const cached = await getRedisSession(sessionId)
  if (!cached) return null

  return {
    id: cached.user.id,
    email: cached.user.email,
    name: cached.user.name,
    avatarUrl: cached.user.avatarUrl,
    isAdmin: cached.user.isAdmin,
  }
}

export async function createSession(
  userId: string,
  workspaceId: string | null,
  req?: NextRequest,
  options: CreateSessionOptions = {}
) {
  const { invalidateExisting = true, maxConcurrentSessions = 5 } = options

  const ipAddress = req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const userAgent = req?.headers.get("user-agent") || "unknown"

  if (invalidateExisting) {
    await deleteAllUserSessions(userId)
    await deleteAllUserRefreshTokens(userId)

    logger.info({ userId }, "[Session Security] Invalidated existing sessions for user")
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      memberships: {
        where: workspaceId ? { workspaceId } : undefined,
        include: {
          workspace: true,
          customRole: {
            select: { id: true, name: true },
          },
        },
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
  }

  const workspaceInfo = workspace ? {
    id: workspace.id,
    name: workspace.name,
    hasBranches: workspace.hasBranches,
    autoAssignLeads: workspace.autoAssignLeads,
  } : null

  const cleanedCustomRoleName = sanitizeCustomRoleName(membership?.customRole?.name ?? null)
  const membershipInfo = membership ? {
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    branchId: membership.branchId,
    customRoleId: membership.customRoleId,
    customRoleName: cleanedCustomRoleName,
  } : null

  const sessionData = await createRedisSession(
    userId,
    workspaceId,
    userInfo,
    workspaceInfo,
    membershipInfo,
    ipAddress,
    userAgent
  )

  return {
    session: {
      id: sessionData.id,
      expiresAt: new Date(sessionData.expiresAt),
    },
    ipAddress,
    userAgent,
  }
}

export async function createRefreshToken(userId: string, req?: NextRequest) {
  const ipAddress = req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const userAgent = req?.headers.get("user-agent") || "unknown"

  return createRefreshTokenRedis(userId, ipAddress, userAgent)
}

export async function deleteSession(sessionId: string) {
  await deleteRedisSession(sessionId)
}

export async function invalidateAllUserSessions(userId: string) {
  await deleteAllUserSessions(userId)
  await deleteAllUserRefreshTokens(userId)
}

function validateSessionContext(cached: CachedSession, req: NextRequest): { valid: boolean; reason?: string } {
  const currentIP = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const currentUA = req.headers.get("user-agent") || "unknown"

  if (cached.session.ipAddress !== "unknown" && currentIP !== "unknown") {
    const cachedIPParts = cached.session.ipAddress.split(".").slice(0, 2).join(".")
    const currentIPParts = currentIP.split(".").slice(0, 2).join(".")

    if (cachedIPParts !== currentIPParts && cached.session.ipAddress !== currentIP) {
      const cachedUABase = cached.session.userAgent.split("/")[0]
      const currentUABase = currentUA.split("/")[0]

      if (cachedUABase !== currentUABase) {
        logger.warn({ sessionId: cached.session.id, oldIP: cached.session.ipAddress, newIP: currentIP }, "[Session Security] Suspicious context change")
        return { valid: false, reason: "context_changed" }
      }
    }
  }

  return { valid: true }
}

export async function getAuth(req: NextRequest): Promise<AuthContext | null> {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value

  if (sessionId) {
    const cached = await getRedisSession(sessionId)
    if (cached) {
      const syncedCached = await syncCachedMembership(sessionId, cached)
      if (!syncedCached) {
        return null
      }

      const contextCheck = validateSessionContext(syncedCached, req)
      if (!contextCheck.valid) {
        logger.warn({ sessionId, reason: contextCheck.reason }, "[Session Security] Session invalidated")
        await deleteRedisSession(sessionId)
        return null
      }

      if (needsSessionRotation(syncedCached)) {
        const rotated = await rotateSession(sessionId)
        if (rotated) {
          try {
            const cookieStore = await cookies()
            cookieStore.set(SESSION_COOKIE_NAME, rotated.newSessionId, {
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "strict",
              path: "/",
              expires: new Date(rotated.session.session.expiresAt),
            })
          } catch (error) {
            logger.warn({ err: error, userId: rotated.session.session.userId }, "Failed to set rotated session cookie")
          }
          return cachedToAuthContext(rotated.session)
        }
      }
      return cachedToAuthContext(syncedCached)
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

  const refreshData = await validateRefreshToken(refreshToken)
  if (!refreshData) {
    return null
  }

  await deleteRefreshToken(refreshData.tokenHash, refreshData.userId)

  const user = await prisma.user.findUnique({
    where: { id: refreshData.userId },
    include: {
      memberships: {
        include: {
          workspace: true,
          customRole: {
            select: { id: true, name: true },
          },
        },
        take: 1,
      },
    },
  })

  if (!user) {
    return null
  }

  const membership = user.memberships[0] || null
  const workspace = membership?.workspace || null

  const ipAddress = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const userAgent = req.headers.get("user-agent") || "unknown"

  const userInfo = {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    isAdmin: user.isAdmin,
  }

  const workspaceInfo = workspace ? {
    id: workspace.id,
    name: workspace.name,
    hasBranches: workspace.hasBranches,
    autoAssignLeads: workspace.autoAssignLeads,
  } : null

  const cleanedCustomRoleName = sanitizeCustomRoleName(membership?.customRole?.name ?? null)
  const membershipInfo = membership ? {
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    branchId: membership.branchId,
    customRoleId: membership.customRoleId,
    customRoleName: cleanedCustomRoleName,
  } : null

  const sessionData = await createRedisSession(
    user.id,
    workspace?.id || null,
    userInfo,
    workspaceInfo,
    membershipInfo,
    ipAddress,
    userAgent
  )

  try {
    const cookieStore = await cookies()
    cookieStore.set(SESSION_COOKIE_NAME, sessionData.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: new Date(sessionData.expiresAt),
    })
  } catch (error) {
    logger.warn({ err: error, userId: user.id }, "Failed to set refresh session cookie")
  }

  return {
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
      autoAssignLeads: workspace.autoAssignLeads,
      createdAt: workspace.createdAt,
    } : null,
    membership: membership ? {
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role,
      branchId: membership.branchId,
      customRoleId: membership.customRoleId,
      customRoleName: cleanedCustomRoleName,
    } : null,
  }
}

export async function switchWorkspace(sessionId: string, workspaceId: string, userId: string): Promise<boolean> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: {
      workspace: true,
      customRole: {
        select: { id: true, name: true },
      },
    },
  })

  if (!membership) {
    return false
  }

  const workspaceInfo = {
    id: membership.workspace.id,
    name: membership.workspace.name,
    hasBranches: membership.workspace.hasBranches,
  }

  const cleanedCustomRoleName = sanitizeCustomRoleName(membership.customRole?.name ?? null)
  const membershipInfo = {
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    branchId: membership.branchId,
    customRoleId: membership.customRoleId,
    customRoleName: cleanedCustomRoleName,
  }

  return updateSessionWorkspace(sessionId, workspaceInfo, membershipInfo)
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
      createdAt: auth.workspace.createdAt,
    } : null,
    membership: auth.membership ? {
      workspaceId: auth.membership.workspaceId,
      role: auth.membership.role,
      userId: auth.membership.userId,
      customRoleId: auth.membership.customRoleId,
      customRoleName: cleanedCustomRoleName,
      displayRole: getDisplayRole(auth.membership.role, cleanedCustomRoleName),
    } : null,
  }
}

export const ROLE_RANK: Record<Role, number> = {
  custom: 1,
  admin: 2,
} as const

export const getAuthSession = getSession
