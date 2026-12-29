import { redis, withRedisOperationTimeout } from "../redis"
import { prisma } from "../db"
import { logger } from "../logger"
import { getWorkspaceTimeZone } from "../services/analytics/workspace-time-zone"
import { DEFAULT_WORKSPACE_LOCALIZATION } from "@/lib/shared/workspace-modules"
import type { InputJsonValue } from "@prisma/client/runtime/library"

const USER_CACHE_PREFIX = "user:"
const USER_PREFS_PREFIX = "userprefs:"
const USER_SETTINGS_PREFIX = "usersettings:"
const DEFAULT_USER_TTL = 1800
const DEFAULT_PREFS_TTL = 3600
const LEGACY_RESERVED_ROLE_NAMES = new Set(["agent", "manager", "member", "custom"])

let redisAvailable = true
let lastRedisCheck = 0
const REDIS_CHECK_INTERVAL = 30000

function sanitizeCustomRoleName(name?: string | null): string | null {
  const normalized = (name ?? "").trim()
  if (!normalized) return null
  if (LEGACY_RESERVED_ROLE_NAMES.has(normalized.toLowerCase())) return null
  return normalized
}

async function isRedisAvailable(): Promise<boolean> {
  const now = Date.now()
  if (now - lastRedisCheck < REDIS_CHECK_INTERVAL && !redisAvailable) {
    return false
  }
  
  try {
    await withRedisOperationTimeout(redis.ping(), "user_cache_ping")
    redisAvailable = true
    lastRedisCheck = now
    return true
  } catch (error) {
    logger.debug({ err: error }, "Redis health check failed, falling back to DB")
    redisAvailable = false
    lastRedisCheck = now
    return false
  }
}

async function safeRedisGet<T = string>(key: string): Promise<T | null> {
  if (!await isRedisAvailable()) return null
  try {
    const data = await withRedisOperationTimeout(redis.get(key), "user_cache_get")
    if (!data) return null
    return data as T
  } catch (error) {
    logger.debug({ err: error, key }, "Redis GET failed")
    redisAvailable = false
    return null
  }
}

async function safeRedisSet(key: string, value: string, ttl: number): Promise<void> {
  if (!await isRedisAvailable()) return
  try {
    await withRedisOperationTimeout(redis.set(key, value, { ex: ttl }), "user_cache_set")
  } catch (error) {
    logger.debug({ err: error, key }, "Redis SET failed")
    redisAvailable = false
  }
}

async function safeRedisDel(key: string): Promise<void> {
  if (!await isRedisAvailable()) return
  try {
    await withRedisOperationTimeout(redis.del(key), "user_cache_del")
  } catch (error) {
    logger.debug({ err: error, key }, "Redis DEL failed")
    redisAvailable = false
  }
}

export interface UserPreferences {
  theme?: "light" | "dark" | "system"
  language?: string
  timezone?: string
  emailNotifications?: boolean
  pushNotifications?: boolean
  sidebarCollapsed?: boolean
  defaultView?: string
  kanbanSettings?: Record<string, unknown>
  dashboardConfig?: Record<string, unknown>
}

export interface UserSettings {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  workspaces: Array<{
    workspaceId: string
    workspaceName: string
    role: string
    customRoleName: string | null
    branchId: string | null
    departmentId: string | null
  }>
}

interface UserSettingsMembershipRow {
  workspaceId: string
  role: string
  customRole: {
    name: string | null
  } | null
  branchId: string | null
  departmentId: string | null
  workspace: {
    name: string
  }
}

interface UserSettingsRow {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  memberships: UserSettingsMembershipRow[]
}

export async function getCachedUserSettings(userId: string): Promise<UserSettings | null> {
  try {
    const cacheKey = `${USER_SETTINGS_PREFIX}${userId}`
    const cached = await safeRedisGet<UserSettings | string>(cacheKey)
    
    if (cached) {
      if (typeof cached !== "string") return cached as UserSettings
      return JSON.parse(cached as string) as UserSettings
    }
    
    const user = (await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        isAdmin: true,
        memberships: {
          select: {
            workspaceId: true,
            role: true,
            customRole: {
              select: {
                name: true,
              },
            },
            branchId: true,
            departmentId: true,
            workspace: {
              select: { name: true }
            }
          }
        }
      }
    })) as UserSettingsRow | null
    
    if (!user) return null
    
    const settings: UserSettings = {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      isAdmin: user.isAdmin,
      workspaces: user.memberships.map((m: UserSettingsMembershipRow) => {
        const cleanedCustomRoleName = sanitizeCustomRoleName(m.customRole?.name ?? null)

        return {
          workspaceId: m.workspaceId,
          workspaceName: m.workspace.name,
          role: m.role === "admin" ? "admin" : (cleanedCustomRoleName || "Rol biriktirilmagan"),
          customRoleName: cleanedCustomRoleName,
          branchId: m.branchId,
          departmentId: m.departmentId,
        }
      }),
    }
    
    await safeRedisSet(cacheKey, JSON.stringify(settings), DEFAULT_USER_TTL)
    
    return settings
  } catch (error) {
    logger.error({ err: error, userId }, "Failed to get cached user settings")
    return null
  }
}

export async function invalidateUserSettings(userId: string): Promise<void> {
  try {
    await safeRedisDel(`${USER_SETTINGS_PREFIX}${userId}`)
    logger.debug({ userId }, "User settings cache invalidated")
  } catch (error) {
    logger.error({ err: error, userId }, "Failed to invalidate user settings cache")
  }
}

export async function getCachedUserPreferences(userId: string): Promise<UserPreferences | null> {
  try {
    const cacheKey = `${USER_PREFS_PREFIX}${userId}`
    const cached = await safeRedisGet<UserPreferences | string>(cacheKey)
    
    if (cached) {
      if (typeof cached !== "string") return cached as UserPreferences
      return JSON.parse(cached as string) as UserPreferences
    }
    
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        kanbanSettings: true,
        dashboardConfig: true,
      }
    })
    
    if (!user) return null
    
    const prefs: UserPreferences = {
      theme: "system",
      language: "uz",
      // Foydalanuvchi darajasidagi standart; workspace konteksida getUserSessionData
      // uni workspace IANA timezone'i bilan almashtiradi
      timezone: DEFAULT_WORKSPACE_LOCALIZATION.timezone,
      emailNotifications: true,
      pushNotifications: true,
      sidebarCollapsed: false,
      defaultView: "dashboard",
      kanbanSettings: user.kanbanSettings as Record<string, unknown> || {},
      dashboardConfig: user.dashboardConfig as Record<string, unknown> || {},
    }
    
    await safeRedisSet(cacheKey, JSON.stringify(prefs), DEFAULT_PREFS_TTL)
    
    return prefs
  } catch (error) {
    logger.error({ err: error, userId }, "Failed to get cached user preferences")
    return null
  }
}

export async function setCachedUserPreferences(
  userId: string, 
  prefs: Partial<UserPreferences>
): Promise<void> {
  try {
    const cacheKey = `${USER_PREFS_PREFIX}${userId}`
    
    const existing = await getCachedUserPreferences(userId)
    const merged = { ...existing, ...prefs }
    
    await safeRedisSet(cacheKey, JSON.stringify(merged), DEFAULT_PREFS_TTL)
    
    if (merged.kanbanSettings !== undefined || merged.dashboardConfig !== undefined) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          ...(merged.kanbanSettings !== undefined && { kanbanSettings: merged.kanbanSettings as InputJsonValue }),
          ...(merged.dashboardConfig !== undefined && { dashboardConfig: merged.dashboardConfig as InputJsonValue }),
        }
      })
    }
    
    logger.debug({ userId }, "User preferences cached and saved")
  } catch (error) {
    logger.error({ err: error, userId }, "Failed to set cached user preferences")
  }
}

export async function invalidateUserPreferences(userId: string): Promise<void> {
  try {
    await safeRedisDel(`${USER_PREFS_PREFIX}${userId}`)
    logger.debug({ userId }, "User preferences cache invalidated")
  } catch (error) {
    logger.error({ err: error, userId }, "Failed to invalidate user preferences cache")
  }
}

export async function invalidateAllUserCache(userId: string): Promise<void> {
  await Promise.all([
    invalidateUserSettings(userId),
    invalidateUserPreferences(userId),
    safeRedisDel(`${USER_CACHE_PREFIX}${userId}`),
  ])
}

export async function getUserSessionData(userId: string, workspaceId: string): Promise<{
  settings: UserSettings | null
  preferences: UserPreferences | null
  workspaceRole: string | null
}> {
  const [settings, preferences, workspaceTimeZone] = await Promise.all([
    getCachedUserSettings(userId),
    getCachedUserPreferences(userId),
    getWorkspaceTimeZone(workspaceId),
  ])
  
  const workspaceRole =
    settings?.workspaces.find((w) => w.workspaceId === workspaceId)?.role || null
  
  return {
    settings,
    // Vaqt hisob-kitoblari workspace timezone'ida bo'lishi kerak (qat'iy Asia/Tashkent emas)
    preferences: preferences ? { ...preferences, timezone: workspaceTimeZone } : null,
    workspaceRole,
  }
}

export async function preloadUserCache(userId: string): Promise<void> {
  await Promise.all([
    getCachedUserSettings(userId),
    getCachedUserPreferences(userId),
  ])
}
