// Telegram session health check
import { Redis } from "ioredis"
import { prisma } from "./db"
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

async function getHealthCheckSubscriber(): Promise<Redis> {
  if (!healthCheckSubscriber) {
    const redisUrl = process.env.REDIS_URL!
    healthCheckSubscriber = new Redis(redisUrl, {
      tls: redisUrl.includes('upstash.io') ? { rejectUnauthorized: false } :
           redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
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
  }, 5 * 60 * 1000)
  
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
  const sessions = await prisma.telegramSession.findMany({
    where: {
      status: { in: ["connected", "active"] }
    },
    include: {
      channelAccount: true
    }
  })
  
  for (const session of sessions) {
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
        logger.warn({ 
          channelAccountId: session.channelAccountId,
          error: response?.error 
        }, "Telegram session appears invalid")
        
        // Mark as disconnected
        await prisma.channelAccount.update({
          where: { id: session.channelAccountId },
          data: { status: "disconnected" }
        })
        
        await prisma.telegramSession.update({
          where: { channelAccountId: session.channelAccountId },
          data: { status: "disconnected" }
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
  return new Promise(async (resolve) => {
    let isResolved = false
    const subscriber = await getHealthCheckSubscriber()
    
    const timeoutId = setTimeout(() => {
      if (!isResolved) {
        isResolved = true
        resolve(null)
      }
    }, timeout)

    const handler = (channel: string, message: string) => {
      if (isResolved) return
      
      if (channel === telegramChannels.userInfo) {
        try {
          const data = JSON.parse(message)
          if (data.requestId === requestId) {
            isResolved = true
            clearTimeout(timeoutId)
            subscriber.removeListener("message", handler)
            resolve(data)
          }
        } catch (error) {
          // Ignore parse errors
        }
      }
    }

    subscriber.on("message", handler)
  })
}
