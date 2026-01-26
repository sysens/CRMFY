/**
 * Rate Limiting Middleware
 * 
 * Uses Redis for distributed rate limiting
 * Supports multiple strategies: fixed window, sliding window
 */

import { redis } from "./redis"
import { logger } from "./logger"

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

  try {
    // Get current count
    const current = await redis.get(key)
    const count = current ? parseInt(current) : 0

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
    const newCount = await redis.incr(key)
    
    // Set expiry on first request in window
    if (newCount === 1) {
      await redis.pexpire(key, windowMs)
    }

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
    await redis.zremrangebyscore(key, 0, windowStart)

    // Count current requests
    const count = await redis.zcard(key)

    if (count >= maxRequests) {
      // Get oldest request timestamp
      const oldest = await redis.zrange(key, 0, 0, { withScores: true })
      const oldestTimestamp = oldest.length > 0 ? oldest[0].score : now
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
    await redis.zadd(key, { score: now, member: `${now}-${Math.random()}` })
    
    // Set expiry
    await redis.pexpire(key, windowMs)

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
