// Telegram session health check
import { Redis } from "ioredis"
import { isDatabasePoolPressureError, prisma, recoverPrismaAfterPoolPressure } from "./db"
import { logger } from "./logger"
import { redis } from "./redis"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  getMe: withTelegramPrefix("telegram:get-me"),
  userInfo: withTelegramPrefix("telegram:user-info"),
}

let healthCheckInterval: NodeJS.Timeout | null = null
let healthCheckSubscriber: Redis | null = null
const activeHealthChecks = new Map<string, Promise<TelegramHealthResponse | null>>()
let healthCheckRunning = false
let healthCheckBackoffUntilMs = 0
let healthCheckBackoffMs = 0

const HEALTH_CHECK_INTERVAL_MS = 5 * 60 * 1000
const HEALTH_CHECK_MAX_BACKOFF_MS = 10 * 60 * 1000
const BACKGROUND_JOB_JITTER_MS = Number(
  process.env.BACKGROUND_JOB_JITTER_MS || "30000"
)
const REDIS_COMMAND_TIMEOUT_MS = Number(process.env.REDIS_COMMAND_TIMEOUT_MS || "1500")
const REDIS_CONNECT_TIMEOUT_MS = Number(process.env.REDIS_CONNECT_TIMEOUT_MS || "5000")

async function getHealthCheckSubscriber(): Promise<Redis> {
  if (!healthCheckSubscriber) {
    const redisUrl = process.env.REDIS_URL!
    const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
    healthCheckSubscriber = new Redis(redisUrl, {
      tls: redisUrl.startsWith('rediss://')
        ? { rejectUnauthorized: !allowInsecureTls }
        : undefined,
      // Health-check subscriber is long-lived; do not fail requests after fixed retries.
      maxRetriesPerRequest: null,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      // This is a pub/sub subscriber. It can sit idle while no Telegram
      // response is being published, so socket idle timeout would be a false
      // positive disconnect.
      socketTimeout: 0,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      retryStrategy: (times) => Math.min(times * 200, 5000),
    })
    await healthCheckSubscriber.subscribe(telegramChannels.userInfo)
  }
  return healthCheckSubscriber
}

export async function startTelegramHealthCheck() {
  if (healthCheckInterval) return
  
  // Check every 5 minutes
  healthCheckInterval = setInterval(async () => {
    try {
      await checkTelegramSessions()
    } catch (error) {
      logger.error({ error }, "Telegram health check failed")
    }
  }, HEALTH_CHECK_INTERVAL_MS + Math.floor(Math.random() * BACKGROUND_JOB_JITTER_MS))
  
  logger.info("Telegram health check started")
}

export async function stopTelegramHealthCheck() {
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval)
    healthCheckInterval = null
    logger.info("Telegram health check stopped")
  }
  
  // ✅ Cleanup subscriber
  if (healthCheckSubscriber) {
    try {
      await healthCheckSubscriber.unsubscribe(telegramChannels.userInfo)
      await healthCheckSubscriber.quit()
      healthCheckSubscriber = null
    } catch (error) {
      logger.error({ error }, "Failed to cleanup health check subscriber")
    }
  }
}

async function checkTelegramSessions() {
  const now = Date.now()
  if (healthCheckRunning) {
    logger.debug("Telegram health check already running, skipping overlapping tick")
    return
  }
  if (healthCheckBackoffUntilMs > now) {
    logger.debug({ retryAt: new Date(healthCheckBackoffUntilMs).toISOString() }, "Telegram health check in backoff, skipping tick")
    return
  }

  healthCheckRunning = true
  try {
  const sessions = await prisma.telegramSession.findMany({
    where: {
      status: { in: ["connected", "active"] },
      channelAccount: {
        provider: "telegram",
        status: { in: ["connected", "active"] },
      },
    },
    include: {
      channelAccount: true
    }
  })
  
  for (const session of sessions) {
    if (!["connected", "active"].includes(session.channelAccount.status)) {
      logger.debug?.(
        {
          channelAccountId: session.channelAccountId,
          channelAccountStatus: session.channelAccount.status,
          sessionStatus: session.status,
        },
        "Skipping Telegram health check for incomplete account"
      )
      continue
    }

    // Check if session is still valid by requesting user info
    const requestId = `health-check-${Date.now()}-${session.channelAccountId}`
    
    try {
      // Publish request to telegram-service
      await redis.publish(telegramChannels.getMe, JSON.stringify({
        channelAccountId: session.channelAccountId,
        requestId,
      }))
      
      // Wait for response (with timeout)
      const response = await waitForResponse(requestId, 10000)
      
      if (!response || !response.success) {
        const errorMessage = response?.error ?? "No response"
        logger.warn(
          {
            channelAccountId: session.channelAccountId,
            error: errorMessage,
          },
          "Telegram session appears invalid"
        )

        // Fail-open for health check timeouts/unknown errors to avoid false disconnects.
        const shouldDisconnect =
          typeof errorMessage === "string" &&
          /SESSION_REVOKED|AUTH_KEY_UNREGISTERED|AUTH_KEY_DUPLICATED|USER_DEACTIVATED|PHONE_NUMBER_INVALID/i.test(
            errorMessage
          )

        if (!shouldDisconnect) {
          continue
        }

        await prisma.channelAccount.update({
          where: { id: session.channelAccountId },
          data: { status: "disconnected" },
        })

        await prisma.telegramSession.update({
          where: { channelAccountId: session.channelAccountId },
          data: { status: "disconnected" },
        })

        logger.info({ channelAccountId: session.channelAccountId }, "Marked Telegram session as disconnected")
      }
    } catch (error) {
      logger.error({ 
        error, 
        channelAccountId: session.channelAccountId 
      }, "Failed to check Telegram session")
    }
  }
  healthCheckBackoffMs = 0
  } catch (error) {
    if (error instanceof Error && isDatabasePoolPressureError(error)) {
      healthCheckBackoffMs = Math.min(
        healthCheckBackoffMs > 0 ? healthCheckBackoffMs * 2 : 60_000,
        HEALTH_CHECK_MAX_BACKOFF_MS
      )
      healthCheckBackoffUntilMs = Date.now() + healthCheckBackoffMs
      await recoverPrismaAfterPoolPressure("telegram-health-check")
      logger.warn(
        { err: error, backoffMs: healthCheckBackoffMs },
        "Telegram health check skipped after database pool pressure"
      )
      return
    }
    throw error
  } finally {
    healthCheckRunning = false
  }
}

interface TelegramHealthResponse {
  requestId: string
  success: boolean
  error?: string
  user?: {
    firstName: string
    username: string
  }
}

async function waitForResponse(requestId: string, timeout: number): Promise<TelegramHealthResponse | null> {
  const existing = activeHealthChecks.get(requestId)
  if (existing) return existing

  const subscriber = await getHealthCheckSubscriber()
  const promise = new Promise<TelegramHealthResponse | null>((resolve) => {
    let isResolved = false
    let handler: ((channel: string, message: string) => void) | null = null

    const cleanup = () => {
      if (handler) {
        subscriber.removeListener("message", handler)
        handler = null
      }
      activeHealthChecks.delete(requestId)
    }

    const timeoutId = setTimeout(() => {
      if (!isResolved) {
        isResolved = true
        cleanup()
        resolve(null)
      }
    }, timeout)

    handler = (channel: string, message: string) => {
      if (isResolved) return
      
      if (channel === telegramChannels.userInfo) {
        try {
          const data = JSON.parse(message)
          if (data.requestId === requestId) {
            isResolved = true
            clearTimeout(timeoutId)
            cleanup()
            resolve(data)
          }
        } catch {
          // Ignore parse errors
        }
      }
    }

    subscriber.on("message", handler)
  })

  activeHealthChecks.set(requestId, promise)
  return promise
}
