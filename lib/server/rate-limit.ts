/**
 * Rate Limiting Middleware
 *
 * Uses Redis for distributed rate limiting
 * Supports multiple strategies: fixed window, sliding window
 * Short in-memory "pass" cache reduces Redis GET+INCR when same identifier is allowed repeatedly.
 */

import { redis } from "./redis"
import { logger } from "./logger"

/** Bir xil identifier uchun so‘nggi “allowed” ni ~1s saqlab, Redis chaqiruvlarini kamaytiradi */
const RATE_LIMIT_PASS_CACHE_MS = 800
const REDIS_RATE_LIMIT_TIMEOUT_MS = Number(process.env.REDIS_RATE_LIMIT_TIMEOUT_MS || "800")
const rateLimitPassCache = new Map<string, number>()

function cleanupRateLimitPassCache(): void {
  const now = Date.now()
  for (const [k, allowedAt] of rateLimitPassCache.entries()) {
    if (now - allowedAt > RATE_LIMIT_PASS_CACHE_MS) rateLimitPassCache.delete(k)
  }
}

async function withRedisTimeout<T>(operation: Promise<T>, operationName: string): Promise<T> {
  let timeoutHandle: NodeJS.Timeout | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error(`redis_${operationName}_timeout`))
    }, REDIS_RATE_LIMIT_TIMEOUT_MS)
  })

  try {
    return await Promise.race([operation, timeoutPromise])
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle)
    }
  }
}

interface RateLimitConfig {
  windowMs: number // Time window in milliseconds
  maxRequests: number // Max requests per window
  keyPrefix?: string // Redis key prefix
  skipSuccessfulRequests?: boolean // Don't count successful requests
  skipFailedRequests?: boolean // Don't count failed requests
}

interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: Date
  retryAfter?: number // Seconds until reset
}

/**
 * Fixed window rate limiter
 */
export async function checkRateLimit(
  identifier: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const {
    windowMs,
    maxRequests,
    keyPrefix = "ratelimit",
  } = config

  const key = `${keyPrefix}:${identifier}`
  const now = Date.now()
  const windowStart = Math.floor(now / windowMs) * windowMs
  const windowEnd = windowStart + windowMs
  const resetAt = new Date(windowEnd)

  const cachedAllowedAt = rateLimitPassCache.get(key)
  if (cachedAllowedAt != null && now - cachedAllowedAt < RATE_LIMIT_PASS_CACHE_MS) {
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), resetAt }
  }
  if (rateLimitPassCache.size > 5000) cleanupRateLimitPassCache()

  try {
    // Get current count
    const current = await withRedisTimeout(redis.get<string>(key), "get")
    const count = typeof current === "string" ? Number.parseInt(current, 10) || 0 : 0

    if (count >= maxRequests) {
      const retryAfter = Math.ceil((windowEnd - now) / 1000)
      
      logger.debug({
        identifier,
        count,
        maxRequests,
        retryAfter,
      }, "Rate limit exceeded")

      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfter,
      }
    }

    // Increment counter
    const newCount = await withRedisTimeout(redis.incr(key), "incr")
    
    // Set expiry on first request in window
    if (newCount === 1) {
      await withRedisTimeout(redis.pexpire(key, windowMs), "pexpire")
    }

    rateLimitPassCache.set(key, now)
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - newCount),
      resetAt,
    }
  } catch (error) {
    logger.error({ err: error, identifier }, "Rate limit check failed")
    
    // Fail open - allow request if Redis is down
    return {
      allowed: true,
      remaining: maxRequests,
      resetAt,
    }
  }
}

/**
 * Sliding window rate limiter (more accurate but more expensive)
 */
export async function checkRateLimitSliding(
  identifier: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const {
    windowMs,
    maxRequests,
    keyPrefix = "ratelimit:sliding",
  } = config

  const key = `${keyPrefix}:${identifier}`
  const now = Date.now()
  const windowStart = now - windowMs
  const resetAt = new Date(now + windowMs)

  try {
    // Remove old entries
    await withRedisTimeout(redis.zremrangebyscore(key, 0, windowStart), "zremrangebyscore")

    // Count current requests
    const count = await withRedisTimeout(redis.zcard(key), "zcard")

    if (count >= maxRequests) {
      // Get oldest request timestamp
      const oldest = await withRedisTimeout(
        redis.zrange(key, 0, 0, { withScores: true }),
        "zrange"
      )
      let oldestTimestamp = now
      
      if (oldest.length > 0) {
        const firstItem = oldest[0]
        if (firstItem && typeof firstItem === 'object' && 'score' in firstItem) {
          const scoreValue = firstItem.score
          if (scoreValue !== null && scoreValue !== undefined && typeof scoreValue === 'number') {
            oldestTimestamp = scoreValue
          }
        }
      }
      
      const retryAfter = Math.ceil((oldestTimestamp + windowMs - now) / 1000)

      logger.debug({
        identifier,
        count,
        maxRequests,
        retryAfter,
      }, "Rate limit exceeded (sliding window)")

      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfter,
      }
    }

    // Add current request
    await withRedisTimeout(redis.zadd(key, { score: now, member: `${now}-${Math.random()}` }), "zadd")
    
    // Set expiry
    await withRedisTimeout(redis.pexpire(key, windowMs), "pexpire")

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - count - 1),
      resetAt,
    }
  } catch (error) {
    logger.error({ err: error, identifier }, "Sliding rate limit check failed")
    
    // Fail open
    return {
      allowed: true,
      remaining: maxRequests,
      resetAt,
    }
  }
}

/**
 * Rate limit middleware for Next.js API routes
 */
export function createRateLimiter(config: RateLimitConfig) {
  return async (identifier: string): Promise<RateLimitResult> => {
    return checkRateLimit(identifier, config)
  }
}

/**
 * Get rate limit headers for HTTP response
 */
export function getRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.remaining + (result.allowed ? 1 : 0)),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': result.resetAt.toISOString(),
  }

  if (result.retryAfter) {
    headers['Retry-After'] = String(result.retryAfter)
  }

  return headers
}

// ✅ Pre-configured rate limiters
export const mediaRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 30, // 30 requests per minute
  keyPrefix: "ratelimit:media",
})

export const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 100, // 100 requests per minute
  keyPrefix: "ratelimit:api",
})

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5, // 5 attempts per 15 minutes
  keyPrefix: "ratelimit:auth",
})

logger.info("Rate limiters initialized")

// ✅ Helper function to get IP address from request
export function getIP(req: any): string {
  // Try various headers for IP address
  const forwarded = req.headers.get?.('x-forwarded-for') || req.headers['x-forwarded-for']
  const realIp = req.headers.get?.('x-real-ip') || req.headers['x-real-ip']
  const cfConnectingIp = req.headers.get?.('cf-connecting-ip') || req.headers['cf-connecting-ip']
  
  if (forwarded) {
    const ips = forwarded.split(',')
    return ips[0].trim()
  }
  
  if (realIp) {
    return realIp
  }
  
  if (cfConnectingIp) {
    return cfConnectingIp
  }
  
  // Fallback
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

/**
 * Bitta umumiy API rate limit kaliti — barcha API route larda shu ID ishlatilsa
 * bir IP uchun bitta Redis kalit (ratelimit:api:api:IP) bo‘ladi, GET+INCR kamayadi.
 */
export function getApiRateLimitId(identifier: string, bucket: string = 'default'): string {
  return `api:${bucket}:${identifier}`
}

// ✅ Legacy API wrapper for backward compatibility
interface LegacyRateLimitOptions {
  key: string
  limit: number
  windowSeconds?: number
}

interface LegacyRateLimitResult {
  isAllowed: boolean
  remaining: number
  resetAt: Date
  reset: number // Seconds until reset (for backward compatibility)
  retryAfter?: number // Seconds until retry (for backward compatibility)
}

export async function rateLimit(options: LegacyRateLimitOptions): Promise<LegacyRateLimitResult> {
  const { key, limit, windowSeconds = 60 } = options
  
  const result = await checkRateLimit(key, {
    windowMs: windowSeconds * 1000,
    maxRequests: limit,
    keyPrefix: 'ratelimit:legacy'
  })
  
  // Calculate seconds until reset
  const reset = Math.ceil((result.resetAt.getTime() - Date.now()) / 1000)
  
  return {
    isAllowed: result.allowed,
    remaining: result.remaining,
    resetAt: result.resetAt,
    reset: Math.max(0, reset),
    retryAfter: result.retryAfter
  }
}

// ✅ Backward compatibility wrapper for checkApiRateLimit
export async function checkApiRateLimit(
  identifier: string,
  limit: number = 100,
  windowSeconds: number = 60
): Promise<RateLimitResult> {
  if (limit === 100 && windowSeconds === 60) {
    return apiRateLimiter(identifier)
  }

  const limiter = createRateLimiter({
    windowMs: windowSeconds * 1000,
    maxRequests: limit,
    keyPrefix: "ratelimit:api",
  })

  return limiter(identifier)
}

// ✅ Backward compatibility wrapper for checkExportRateLimit  
export async function checkExportRateLimit(identifier: string): Promise<RateLimitResult> {
  const limiter = createRateLimiter({
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 10, // 10 exports per minute
    keyPrefix: "ratelimit:export",
  })
  return limiter(identifier)
}
