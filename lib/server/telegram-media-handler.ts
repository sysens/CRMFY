import { Redis } from "ioredis"
import { redis } from "./redis"
import { logger } from "./logger"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`

interface MediaResponse {
  success: boolean
  url?: string
  fileName?: string
  mimeType?: string
  fileSize?: number
  error?: string
  code?: string
}

// ✅ Singleton subscriber to prevent connection leak
let sharedSubscriber: Redis | null = null
let subscriberRefCount = 0
let cleanupTimer: NodeJS.Timeout | null = null

function getSharedSubscriber(): Redis {
  if (!sharedSubscriber) {
    const redisUrl = process.env.REDIS_URL
    if (!redisUrl) {
      throw new Error("Redis not configured")
    }
    
    const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
    sharedSubscriber = new Redis(redisUrl, {
      tls: redisUrl.startsWith('rediss://')
        ? { rejectUnauthorized: !allowInsecureTls }
        : undefined,
      // Keep requests queued while Redis reconnects.
      maxRetriesPerRequest: null,
      retryStrategy: (times) => Math.min(times * 200, 5000),
      // Lazily connect; allow offline queue so subscribe/publish
      // can be queued safely until the connection is established.
      lazyConnect: true,
      enableOfflineQueue: true,
    })
    
    sharedSubscriber.on('error', (err) => {
      logger.error({ err }, "Media subscriber error")
    })
    
    logger.debug("Created shared media subscriber")
  }
  
  subscriberRefCount++
  
  // ✅ Cancel any pending cleanup
  if (cleanupTimer) {
    clearTimeout(cleanupTimer)
    cleanupTimer = null
  }
  
  return sharedSubscriber
}

function releaseSharedSubscriber() {
  subscriberRefCount--
  
  // ✅ Cleanup if no active subscriptions
  if (subscriberRefCount <= 0 && sharedSubscriber) {
    subscriberRefCount = 0
    
    // ✅ Cancel any existing cleanup timer
    if (cleanupTimer) {
      clearTimeout(cleanupTimer)
    }
    
    cleanupTimer = setTimeout(async () => {
      if (subscriberRefCount === 0 && sharedSubscriber) {
        try {
          await sharedSubscriber.quit()
          sharedSubscriber = null
          cleanupTimer = null
          logger.debug("Closed shared media subscriber")
        } catch (error) {
          logger.warn({ error }, "Failed to close shared subscriber")
        }
      }
    }, 5000) // 5 second grace period
  }
}

/**
 * Event-driven media response waiting (no polling)
 */
export async function waitForMediaResponse(
  requestId: string,
  timeout: number = 30000
): Promise<MediaResponse> {
  const preConnectedSubscriber = getSharedSubscriber()
  // lazyConnect: true – connect() chaqirmaymiz; "connecting" da qayta connect() "already connecting" xatosini beradi.
  // subscribe() va boshqa buyruqlar offline queue orqali ulanish tugaguncha navbatda turadi.
  if (preConnectedSubscriber.status !== 'ready' && preConnectedSubscriber.status !== 'connecting') {
    try {
      await preConnectedSubscriber.connect()
    } catch (error) {
      logger.error({ error }, "Failed to connect shared media subscriber")
      throw error
    }
  }
  if (preConnectedSubscriber.status === 'connecting') {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Redis connect timeout")), 10000)
      preConnectedSubscriber.once('ready', () => {
        clearTimeout(t)
        resolve()
      })
      preConnectedSubscriber.once('error', (err) => {
        clearTimeout(t)
        reject(err)
      })
    })
  }

  const responseKey = withTelegramPrefix(`telegram:media-response:${requestId}`)
  const cached = await redis.get(responseKey)
  if (typeof cached === 'string' && cached.length > 0) {
    try {
      return JSON.parse(cached) as MediaResponse
    } catch {
      // ignore parse error, continue to wait
    }
  }

  return new Promise((resolve, reject) => {
    let isResolved = false
    let subscriber: Redis | null = null
    let timeoutId: NodeJS.Timeout | null = null
    let pollInterval: NodeJS.Timeout | null = null
    const channel = withTelegramPrefix(`telegram:media-response:${requestId}`)
    let messageHandler: ((ch: string, message: string) => void) | null = null
    
    const cleanup = async () => {
      if (timeoutId) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      if (pollInterval) {
        clearInterval(pollInterval)
        pollInterval = null
      }
      
      if (subscriber) {
        try {
          if (messageHandler) {
            subscriber.removeListener("message", messageHandler)
            messageHandler = null
          }
          await subscriber.unsubscribe(channel)
          releaseSharedSubscriber()
          subscriber = null
        } catch (error) {
          logger.error({ error, requestId }, "Failed to cleanup media subscriber")
        }
      }
    }
    
    timeoutId = setTimeout(async () => {
      if (!isResolved) {
        isResolved = true
        await cleanup()
        reject(new Error("Media download timed out"))
      }
    }, timeout)

    pollInterval = setInterval(async () => {
      if (isResolved) return
      try {
        const payload = await redis.get(responseKey)
        if (typeof payload !== 'string' || payload.length === 0) return
        const result = JSON.parse(payload) as MediaResponse
        isResolved = true
        await cleanup()
        resolve(result)
      } catch {
        // ignore polling errors
      }
    }, 1000)
    
    try {
      subscriber = preConnectedSubscriber
      
      subscriber.subscribe(channel, (err) => {
        if (err) {
          if (!isResolved) {
            isResolved = true
            clearTimeout(timeoutId!)
            cleanup()
            reject(err)
          }
        }
      })
      
      // ✅ Proper error handling
      messageHandler = async (ch: string, message: string) => {
        if (isResolved || ch !== channel) return
        
        try {
          const result = JSON.parse(message) as MediaResponse
          isResolved = true
          await cleanup()
          
          // Delete response from Redis
          await redis.del(withTelegramPrefix(`telegram:media-response:${requestId}`))
          
          resolve(result)
        } catch (error) {
          if (!isResolved) {
            isResolved = true
            await cleanup()
            reject(new Error(`Failed to parse media response: ${error instanceof Error ? error.message : 'Unknown'}`))
          }
        }
      }
      
      subscriber.on("message", messageHandler)
      
    } catch (error) {
      if (!isResolved) {
        isResolved = true
        cleanup()
        reject(error)
      }
    }
  })
}

