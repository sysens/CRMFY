import { logger } from "./logger"
import { isDatabasePoolPressureError, prisma, recoverPrismaAfterPoolPressure } from "./db"
import { activateTelegramClient } from "./telegram"
import { userInfoCache } from "./multi-level-cache"
import {
  TelegramAuthError,
  TelegramConnectionError,
  TelegramTimeoutError,
} from "./telegram/errors/telegram-errors"

interface SessionInfo {
  channelAccountId: string
  lastCheck: number
  isValid: boolean
}

const sessionCache = new Map<string, SessionInfo>()
const sessionCacheTouchedAt = new Map<string, number>()
const pendingChecks = new Map<string, Promise<boolean>>()
const SESSION_CHECK_INTERVAL = 300000 // 5 minutes
const SESSION_REFRESH_THRESHOLD = 3600000 // 1 hour
const SESSION_CACHE_TTL_MS = 30 * 60 * 1000
const SESSION_CACHE_MAX = 1000
const SESSION_CHECK_MAX_BACKOFF_MS = 10 * 60 * 1000
const BACKGROUND_JOB_JITTER_MS = Number(process.env.BACKGROUND_JOB_JITTER_MS || "30000")

const SHOULD_DISCONNECT_PATTERNS = [
  /SESSION_REVOKED/i,
  /AUTH_KEY_UNREGISTERED/i,
  /AUTH_KEY_DUPLICATED/i,
  /USER_DEACTIVATED/i,
  /PHONE_NUMBER_INVALID/i,
  /Session not authorized/i,
]

function shouldForceDisconnect(error: unknown): boolean {
  if (error instanceof TelegramAuthError) {
    return SHOULD_DISCONNECT_PATTERNS.some((pattern) => pattern.test(error.message))
  }
  if (error instanceof Error) {
    return SHOULD_DISCONNECT_PATTERNS.some((pattern) => pattern.test(error.message))
  }
  return false
}

/**
 * Session Auto-Refresh Manager
 * Automatically refreshes expired sessions
 */
export class SessionManager {
  private checkInterval: NodeJS.Timeout | null = null
  private isChecking = false
  private nextAllowedCheckAtMs = 0
  private checkBackoffMs = 0
  
  start() {
    if (this.checkInterval) return
    
    // Check sessions every 5 minutes
    this.checkInterval = setInterval(() => {
      void this.checkAllSessions()
    }, SESSION_CHECK_INTERVAL + Math.floor(Math.random() * BACKGROUND_JOB_JITTER_MS))
    
    logger.info('Session manager started')
  }
  
  stop() {
    if (this.checkInterval) {
      clearInterval(this.checkInterval)
      this.checkInterval = null
    }
    sessionCache.clear()
    sessionCacheTouchedAt.clear()
    logger.info('Session manager stopped')
  }
  
  private async checkAllSessions() {
    const now = Date.now()
    if (this.isChecking) {
      logger.debug('Telegram session check already running, skipping overlapping tick')
      return
    }
    if (this.nextAllowedCheckAtMs > now) {
      logger.debug(
        { retryAt: new Date(this.nextAllowedCheckAtMs).toISOString() },
        'Telegram session check in backoff, skipping tick'
      )
      return
    }

    this.isChecking = true
    try {
      this.cleanupCache()
      const accounts = await prisma.channelAccount.findMany({
        where: {
          provider: 'telegram',
          status: 'active'
        },
        select: {
          id: true,
          workspaceId: true
        }
      })
      
      logger.debug({ count: accounts.length }, 'Checking telegram sessions')
      
      for (const account of accounts) {
        await this.checkSession(account.id, account.workspaceId)
      }
      this.checkBackoffMs = 0
    } catch (error) {
      if (error instanceof Error && isDatabasePoolPressureError(error)) {
        this.checkBackoffMs = Math.min(
          this.checkBackoffMs > 0 ? this.checkBackoffMs * 2 : 60_000,
          SESSION_CHECK_MAX_BACKOFF_MS
        )
        this.nextAllowedCheckAtMs = Date.now() + this.checkBackoffMs
        await recoverPrismaAfterPoolPressure("telegram-session-manager")
        logger.warn(
          { err: error, backoffMs: this.checkBackoffMs },
          'Telegram session check skipped after database pool pressure'
        )
        return
      }
      logger.error({ err: error }, 'Failed to check sessions')
    } finally {
      this.isChecking = false
    }
  }
  
  async checkSession(channelAccountId: string, workspaceId: string): Promise<boolean> {
    const pending = pendingChecks.get(channelAccountId)
    if (pending) return pending

    const work = (async () => {
      const cached = sessionCache.get(channelAccountId)
      const now = Date.now()
    
    // Use cached result if recent
      if (cached && (now - cached.lastCheck) < SESSION_CHECK_INTERVAL) {
        return cached.isValid
      }
    
    try {
      // Try to get user info (tests session validity)
      const userInfo = await activateTelegramClient(channelAccountId)
      
      if (userInfo) {
        sessionCache.set(channelAccountId, {
          channelAccountId,
          lastCheck: now,
          isValid: true
        })
        sessionCacheTouchedAt.set(channelAccountId, now)
        return true
      }
      
      // Session invalid, try to refresh
      logger.warn({ channelAccountId }, 'Session invalid, attempting refresh')
      await this.refreshSession(channelAccountId, workspaceId)
      return false
    } catch (error) {
      if (error instanceof TelegramTimeoutError || error instanceof TelegramConnectionError) {
        logger.warn({ err: error, channelAccountId }, 'Session check timed out; keeping session active')
        sessionCache.set(channelAccountId, {
          channelAccountId,
          lastCheck: now,
          isValid: true,
        })
        sessionCacheTouchedAt.set(channelAccountId, now)
        return true
      }

      if (!shouldForceDisconnect(error)) {
        logger.warn({ err: error, channelAccountId }, 'Session check failed; keeping session active')
        sessionCache.set(channelAccountId, {
          channelAccountId,
          lastCheck: now,
          isValid: true,
        })
        sessionCacheTouchedAt.set(channelAccountId, now)
        return true
      }

      logger.error({ err: error, channelAccountId }, 'Session check failed')

      sessionCache.set(channelAccountId, {
        channelAccountId,
        lastCheck: now,
        isValid: false,
      })
      sessionCacheTouchedAt.set(channelAccountId, now)

      // Mark as disconnected only for explicit auth revoke cases
      await this.markDisconnected(channelAccountId)
      return false
    }
    })()

    pendingChecks.set(channelAccountId, work)
    try {
      return await work
    } finally {
      pendingChecks.delete(channelAccountId)
    }
  }
  
  private async refreshSession(channelAccountId: string, _workspaceId: string) {
    try {
      // Get session from database
      const session = await prisma.telegramSession.findUnique({
        where: { channelAccountId },
        select: { sessionString: true }
      })
      
      if (!session?.sessionString) {
        throw new Error('No session string found')
      }
      
      // Try to re-activate
      const userInfo = await activateTelegramClient(channelAccountId)
      
      if (userInfo) {
        logger.info({ channelAccountId }, 'Session refreshed successfully')
        
        // Update cache
        await userInfoCache.set(channelAccountId, userInfo)
        
        sessionCache.set(channelAccountId, {
          channelAccountId,
          lastCheck: Date.now(),
          isValid: true
        })
        sessionCacheTouchedAt.set(channelAccountId, Date.now())
      } else {
        throw new Error('Failed to refresh session')
      }
    } catch (error) {
      if (error instanceof TelegramTimeoutError || error instanceof TelegramConnectionError) {
        logger.warn({ err: error, channelAccountId }, 'Session refresh timed out; keeping session active')
        return
      }

      const message = error instanceof Error ? error.message : ''
      if (/TELEGRAM_TIMEOUT|Timeout|timed out/i.test(message)) {
        logger.warn({ err: error, channelAccountId }, 'Session refresh timeout; keeping session active')
        return
      }

      if (!shouldForceDisconnect(error)) {
        logger.warn({ err: error, channelAccountId }, 'Session refresh failed; keeping session active')
        return
      }

      logger.error({ err: error, channelAccountId }, 'Session refresh failed')
      await this.markDisconnected(channelAccountId)
    }
  }
  
  private async markDisconnected(channelAccountId: string) {
    try {
      await prisma.channelAccount.update({
        where: { id: channelAccountId },
        data: { status: 'disconnected' }
      })
      
      await prisma.telegramSession.update({
        where: { channelAccountId },
        data: { status: 'disconnected' }
      })
      
      logger.warn({ channelAccountId }, 'Marked session as disconnected')
    } catch (error) {
      logger.error({ err: error, channelAccountId }, 'Failed to mark as disconnected')
    }
  }
  
  // Manual session validation
  async ensureValidSession(channelAccountId: string, workspaceId: string): Promise<boolean> {
    const cached = sessionCache.get(channelAccountId)
    const now = Date.now()
    
    // If recently checked and valid, return true
    if (cached?.isValid && (now - cached.lastCheck) < SESSION_REFRESH_THRESHOLD) {
      return true
    }
    
    // Otherwise, check now
    return await this.checkSession(channelAccountId, workspaceId)
  }
  
  // From the database: sessionCache is filled only in the worker, not in the web process that asks.
  async getMetrics() {
    const [totalSessions, validSessions] = await Promise.all([
      prisma.telegramSession.count(),
      prisma.telegramSession.count({ where: { status: 'connected' } }),
    ])

    return {
      total_sessions: totalSessions,
      valid_sessions: validSessions,
      invalid_sessions: totalSessions - validSessions,
      validity_rate: totalSessions > 0 ? (validSessions / totalSessions * 100).toFixed(2) + '%' : '0%'
    }
  }

  private cleanupCache() {
    const now = Date.now()
    for (const [key, touchedAt] of sessionCacheTouchedAt.entries()) {
      if (now - touchedAt > SESSION_CACHE_TTL_MS) {
        sessionCache.delete(key)
        sessionCacheTouchedAt.delete(key)
      }
    }
    if (sessionCache.size > SESSION_CACHE_MAX) {
      const entries = Array.from(sessionCacheTouchedAt.entries()).sort((a, b) => a[1] - b[1])
      const toRemove = sessionCache.size - SESSION_CACHE_MAX
      for (let i = 0; i < toRemove; i++) {
        const key = entries[i]?.[0]
        if (key) {
          sessionCache.delete(key)
          sessionCacheTouchedAt.delete(key)
        }
      }
    }
  }
}

// Global session manager
export const sessionManager = new SessionManager()

