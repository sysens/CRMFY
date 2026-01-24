// Telegram session health check
import { Redis } from "ioredis"
import { prisma } from "./db"
import { logger } from "./logger"
import { redis } from "./redis"

let healthCheckInterval: NodeJS.Timeout | null = null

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

export function stopTelegramHealthCheck() {
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval)
    healthCheckInterval = null
    logger.info("Telegram health check stopped")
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
      await redis.publish("telegram:get-me", JSON.stringify({
        channelAccountId: session.channelAccountId,
        requestId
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
  return new Promise((resolve) => {
    const timeoutId = setTimeout(() => {
      subscriber.unsubscribe("telegram:user-info")
      subscriber.quit()
      resolve(null)
    }, timeout)
    
    // Create a new Redis subscriber instance
    const redisUrl = process.env.REDIS_URL!
    const subscriber = new Redis(redisUrl, {
      tls: redisUrl.includes('upstash.io') ? { rejectUnauthorized: false } : 
           redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
    })
    
    subscriber.subscribe("telegram:user-info", (err) => {
      if (err) {
        clearTimeout(timeoutId)
        subscriber.quit()
        resolve(null)
      }
    })
    
    subscriber.on("message", (channel, message) => {
      if (channel === "telegram:user-info") {
        try {
          const data = JSON.parse(message)
          if (data.requestId === requestId) {
            clearTimeout(timeoutId)
            subscriber.unsubscribe("telegram:user-info")
            subscriber.quit()
            resolve(data)
          }
        } catch (error) {
          // Ignore parse errors
        }
      }
    })
  })
}
