import { Redis } from "ioredis"
import { redis } from "./redis"
import { logger } from "./logger"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`

export interface MediaResponse {
  success: boolean
  url?: string
  fileName?: string
  mimeType?: string
  fileSize?: number
  error?: string
  code?: string
}

export const TELEGRAM_MEDIA_WAIT_TIMEOUT_MS = readPositiveIntegerEnv(
  "TELEGRAM_MEDIA_WAIT_TIMEOUT_MS",
  180_000
)
export const TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS = TELEGRAM_MEDIA_WAIT_TIMEOUT_MS + 30_000

const MEDIA_URL_CACHE_PREFIX = withTelegramPrefix("telegram:media-url:")
const MEDIA_URL_CACHE_TTL_SEC = 30 * 24 * 3600
const MEDIA_DOWNLOAD_LOCK_PREFIX = withTelegramPrefix("telegram:media-download-lock:")
const MEDIA_DOWNLOAD_LOCK_TTL_SEC = Math.ceil(TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS / 1000)
const MEDIA_CACHE_POLL_INTERVAL_MS = 1000

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name] ?? "")
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : fallback
}

export function buildTelegramMediaCacheKey(channelAccountId: string, fileId: string): string {
  return `${MEDIA_URL_CACHE_PREFIX}${channelAccountId}:${fileId}`
}

function buildTelegramMediaLockKey(channelAccountId: string, fileId: string): string {
  return `${MEDIA_DOWNLOAD_LOCK_PREFIX}${channelAccountId}:${fileId}`
}

export async function getCachedTelegramMediaResponse(
  channelAccountId: string,
  fileId: string
): Promise<MediaResponse | null> {
  const cachedUrl = await redis.get<string>(buildTelegramMediaCacheKey(channelAccountId, fileId))
  if (typeof cachedUrl !== "string" || cachedUrl.length === 0) return null

  return {
    success: true,
    url: cachedUrl,
  }
}

export async function cacheTelegramMediaResponse(
  channelAccountId: string,
  fileId: string,
  response: MediaResponse
): Promise<void> {
  if (!response.success || !response.url) return

  await redis.setex(
    buildTelegramMediaCacheKey(channelAccountId, fileId),
    MEDIA_URL_CACHE_TTL_SEC,
    response.url
  )
}

export async function acquireTelegramMediaDownloadLock(
  channelAccountId: string,
  fileId: string,
  requestId: string
): Promise<boolean> {
  const result = await redis.set(
    buildTelegramMediaLockKey(channelAccountId, fileId),
    requestId,
    { ex: MEDIA_DOWNLOAD_LOCK_TTL_SEC, nx: true }
  )

  return result !== null && result !== false
}

export async function releaseTelegramMediaDownloadLock(
  channelAccountId: string,
  fileId: string,
  requestId: string
): Promise<void> {
  await redis.eval(
    'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
    [buildTelegramMediaLockKey(channelAccountId, fileId)],
    [requestId]
  )
}

export async function waitForCachedTelegramMediaResponse(
  channelAccountId: string,
  fileId: string,
  timeoutMs: number = TELEGRAM_MEDIA_WAIT_TIMEOUT_MS
): Promise<MediaResponse | null> {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    const cached = await getCachedTelegramMediaResponse(channelAccountId, fileId)
    if (cached) return cached
    await new Promise((resolve) => setTimeout(resolve, MEDIA_CACHE_POLL_INTERVAL_MS))
  }

  return null
}

// ✅ Singleton subscriber to prevent connection leak
let sharedSubscriber: Redis | null = null
let subscriberRefCount = 0
let cleanupTimer: NodeJS.Timeout | null = null
let sharedSubscriberReadyPromise: Promise<void> | null = null

function getSharedSubscriber(): Redis {
  if (!sharedSubscriber || sharedSubscriber.status === "end") {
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

async function ensureSharedSubscriberReady(subscriber: Redis): Promise<void> {
  if (subscriber.status === "ready") return

  if (sharedSubscriberReadyPromise) {
    await sharedSubscriberReadyPromise
    return
  }

  sharedSubscriberReadyPromise = new Promise<void>((resolve, reject) => {
    let settled = false
    const timeout = setTimeout(() => {
      cleanup()
      reject(new Error("Redis connect timeout"))
    }, 10_000)

    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve()
    }

    const cleanup = () => {
      clearTimeout(timeout)
      subscriber.off("ready", onReady)
      subscriber.off("error", onError)
      subscriber.off("end", onEnd)
    }

    const onReady = () => finish()
    const onError = (error: Error) => finish(error)
    const onEnd = () => finish(new Error("Redis connection ended before ready"))

    subscriber.once("ready", onReady)
    subscriber.once("error", onError)
    subscriber.once("end", onEnd)

    if (subscriber.status === "ready") {
      finish()
      return
    }

    if (
      subscriber.status === "wait" ||
      subscriber.status === "close" ||
      subscriber.status === "end"
    ) {
      subscriber.connect().catch(onError)
    }
  }).finally(() => {
    sharedSubscriberReadyPromise = null
  })

  await sharedSubscriberReadyPromise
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
          logger.warn({ err: error }, "Failed to close shared subscriber")
        }
      }
    }, 5000) // 5 second grace period
  }
}

/** redis.get() parses JSON itself, so the stored answer usually arrives as an object. */
function parseMediaResponse(stored: unknown): MediaResponse | null {
  return (typeof stored === "string" && stored ? JSON.parse(stored) : stored) || null
}

/**
 * Event-driven media response waiting (no polling)
 */
export async function waitForMediaResponse(
  requestId: string,
  timeout: number = 30000
): Promise<MediaResponse> {
  const preConnectedSubscriber = getSharedSubscriber()
  try {
    await ensureSharedSubscriberReady(preConnectedSubscriber)
  } catch (error) {
    releaseSharedSubscriber()
    logger.error({ err: error }, "Failed to connect shared media subscriber")
    throw error
  }

  const responseKey = withTelegramPrefix(`telegram:media-response:${requestId}`)
  const cached = await redis.get(responseKey)
  try {
    const answer = parseMediaResponse(cached)
    if (answer) {
      releaseSharedSubscriber()
      return answer
    }
  } catch {
    // ignore parse error, continue to wait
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
          logger.error({ err: error, requestId }, "Failed to cleanup media subscriber")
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
        const result = parseMediaResponse(await redis.get(responseKey))
        if (!result) return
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
