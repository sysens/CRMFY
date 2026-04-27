/**
 * Rate Limiting Middleware
 *
 * Uses Redis for distributed rate limiting
 * Supports multiple strategies: fixed window, sliding window
 * Every allowed request must increment the shared counter; allowing pass-cache
 * here weakens throttling under burst traffic and is intentionally avoided.
 */

import { redis } from "./redis"
import { logger } from "./logger"
import { isIP } from "node:net"

const REDIS_RATE_LIMIT_TIMEOUT_MS = Number(
  process.env.REDIS_RATE_LIMIT_TIMEOUT_MS || (process.env.NODE_ENV === "production" ? "800" : "250")
)
const rateLimitMemoryFallback = new Map<string, { count: number; resetAtMs: number }>()

function cleanupRateLimitMemoryFallback(now: number): void {
  for (const [key, entry] of rateLimitMemoryFallback.entries()) {
    if (entry.resetAtMs <= now) {
      rateLimitMemoryFallback.delete(key)
    }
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
  onError?: "allow" | "deny" | "memory-fallback"
  allowProductionMemoryFallback?: boolean
}

interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: Date
  retryAfter?: number // Seconds until reset
}

type RateLimitErrorStrategy = "allow" | "deny" | "memory-fallback"

function getE2ERateLimitNamespace(): string | null {
  if (process.env.E2E_TEST_MODE !== "1") {
    return null
  }

  const explicitNamespace = process.env.E2E_RATE_LIMIT_NAMESPACE?.trim()
  if (explicitNamespace) {
    return explicitNamespace
  }

  return `pid-${process.pid}`
}

function buildRateLimitStorageKey(keyPrefix: string, identifier: string): string {
  const e2eNamespace = getE2ERateLimitNamespace()
  if (!e2eNamespace) {
    return `${keyPrefix}:${identifier}`
  }

  return `${keyPrefix}:e2e:${e2eNamespace}:${identifier}`
}

export function resolveRateLimitOnError(
  strategy: RateLimitErrorStrategy,
  options?: { allowProductionMemoryFallback?: boolean }
): RateLimitErrorStrategy {
  if (process.env.E2E_TEST_MODE === "1" && strategy === "deny") {
    return "memory-fallback"
  }

  if (
    process.env.NODE_ENV === "production" &&
    strategy === "memory-fallback" &&
    options?.allowProductionMemoryFallback !== true &&
    process.env.ALLOW_RATE_LIMIT_MEMORY_FALLBACK_IN_PRODUCTION !== "true"
  ) {
    return "deny"
  }

  return strategy
}

function getDefaultRateLimitOnError(): RateLimitErrorStrategy {
  return resolveRateLimitOnError(
    process.env.NODE_ENV === "production" ? "deny" : "memory-fallback"
  )
}

function checkRateLimitInMemory(
  key: string,
  windowMs: number,
  maxRequests: number
): RateLimitResult {
  const now = Date.now()
  if (rateLimitMemoryFallback.size > 5000) {
    cleanupRateLimitMemoryFallback(now)
  }

  const existing = rateLimitMemoryFallback.get(key)
  if (!existing || existing.resetAtMs <= now) {
    const resetAtMs = now + windowMs
    rateLimitMemoryFallback.set(key, { count: 1, resetAtMs })
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      resetAt: new Date(resetAtMs),
    }
  }

  if (existing.count >= maxRequests) {
    const retryAfter = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000))
    return {
      allowed: false,
      remaining: 0,
      resetAt: new Date(existing.resetAtMs),
      retryAfter,
    }
  }

  existing.count += 1
  rateLimitMemoryFallback.set(key, existing)
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.count),
    resetAt: new Date(existing.resetAtMs),
  }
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
    onError = getDefaultRateLimitOnError(),
    allowProductionMemoryFallback = false,
  } = config
  const effectiveOnError = resolveRateLimitOnError(onError, { allowProductionMemoryFallback })

  const key = buildRateLimitStorageKey(keyPrefix, identifier)
  const now = Date.now()
  const windowStart = Math.floor(now / windowMs) * windowMs
  const windowEnd = windowStart + windowMs
  const resetAt = new Date(windowEnd)

  try {
    // Get current count
    const current = await withRedisTimeout(redis.get<string>(key), "get")
    const count = typeof current === "string" ? Number.parseInt(current, 10) || 0 : 0

    if (count >= maxRequests) {
      const retryAfter = Math.ceil((windowEnd - now) / 1000)
      
      logger.debug?.({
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

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - newCount),
      resetAt,
    }
  } catch (error) {
    if (effectiveOnError === "deny") {
      logger.error({ err: error, identifier }, "Rate limit check failed")
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfter: Math.ceil(windowMs / 1000),
      }
    }

    if (effectiveOnError === "memory-fallback") {
      logger.warn({ err: error, identifier }, "Rate limit Redis unavailable; using memory fallback")
      return checkRateLimitInMemory(key, windowMs, maxRequests)
    }

    logger.warn({ err: error, identifier }, "Rate limit Redis unavailable; allowing request")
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
    onError = getDefaultRateLimitOnError(),
    allowProductionMemoryFallback = false,
  } = config
  const effectiveOnError = resolveRateLimitOnError(onError, { allowProductionMemoryFallback })

  const key = buildRateLimitStorageKey(keyPrefix, identifier)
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

      logger.debug?.({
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
    if (effectiveOnError === "deny") {
      logger.error({ err: error, identifier }, "Sliding rate limit check failed")
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfter: Math.ceil(windowMs / 1000),
      }
    }

    if (effectiveOnError === "memory-fallback") {
      logger.warn({ err: error, identifier }, "Sliding rate limit Redis unavailable; using memory fallback")
      return checkRateLimitInMemory(key, windowMs, maxRequests)
    }

    logger.warn({ err: error, identifier }, "Sliding rate limit Redis unavailable; allowing request")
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
  onError: "memory-fallback",
  allowProductionMemoryFallback: true,
})

export const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 100, // 100 requests per minute
  keyPrefix: "ratelimit:api",
  onError: "memory-fallback",
  allowProductionMemoryFallback: true,
})

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5, // 5 attempts per 15 minutes
  keyPrefix: "ratelimit:auth",
  onError: getDefaultRateLimitOnError(),
})

logger.debug?.("Rate limiters initialized")

// ✅ Helper function to get IP address from request
interface HeaderAccessor {
  get(name: string): string | null
}

interface RequestLike {
  headers?: HeaderAccessor | Record<string, string | string[] | undefined>
  ip?: string
  socket?: {
    remoteAddress?: string
  }
}

function isLoopbackOrPrivateIp(ipAddress: string | null): boolean {
  if (!ipAddress) {
    return false
  }

  const normalized = ipAddress.toLowerCase()
  if (normalized === "::1" || normalized === "127.0.0.1") {
    return true
  }

  if (normalized.startsWith("10.")) {
    return true
  }

  if (normalized.startsWith("192.168.")) {
    return true
  }

  const octets = normalized.split(".")
  if (octets.length === 4 && octets[0] === "172") {
    const secondOctet = Number.parseInt(octets[1] ?? "", 10)
    if (Number.isInteger(secondOctet) && secondOctet >= 16 && secondOctet <= 31) {
      return true
    }
  }

  if (normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true
  }

  if (normalized.startsWith("fe80:")) {
    return true
  }

  return false
}

function readHeaderValue(req: RequestLike, headerName: string): string | null {
  if (!req.headers) {
    return null
  }

  if (typeof req.headers.get === "function") {
    return req.headers.get(headerName)
  }

  const headerMap = req.headers as Record<string, string | string[] | undefined>
  const headerValue =
    headerMap[headerName] ??
    headerMap[headerName.toLowerCase()] ??
    headerMap[headerName.toUpperCase()]
  if (Array.isArray(headerValue)) {
    return headerValue[0] ?? null
  }

  return headerValue ?? null
}

function normalizeIpCandidate(candidate: string | null | undefined): string | null {
  if (!candidate) {
    return null
  }

  const trimmedCandidate = candidate.trim()
  if (!trimmedCandidate) {
    return null
  }

  if (isIP(trimmedCandidate) > 0) {
    return trimmedCandidate
  }

  const bracketMatch = trimmedCandidate.match(/^\[(.+)\](?::\d+)?$/)
  if (bracketMatch) {
    const bracketAddress = bracketMatch[1]
    if (bracketAddress && isIP(bracketAddress) > 0) {
      return bracketAddress
    }
  }

  const hostPortMatch = trimmedCandidate.match(/^([0-9.]+):\d+$/)
  if (hostPortMatch) {
    const hostAddress = hostPortMatch[1]
    if (hostAddress && isIP(hostAddress) > 0) {
      return hostAddress
    }
  }

  return null
}

function getTrustedForwardedIp(req: RequestLike): string | null {
  const forwardedHeader = readHeaderValue(req, "forwarded")
  if (forwardedHeader) {
    const forwardedSegments = forwardedHeader.split(",")
    for (const segment of forwardedSegments) {
      const match = segment.match(/for=(?:"?\[?([^\];",]+)\]?"?)/i)
      const forwardedIp = normalizeIpCandidate(match?.[1] ?? null)
      if (forwardedIp) {
        return forwardedIp
      }
    }
  }

  const cfConnectingIp = normalizeIpCandidate(readHeaderValue(req, "cf-connecting-ip"))
  if (cfConnectingIp) {
    return cfConnectingIp
  }

  const realIp = normalizeIpCandidate(readHeaderValue(req, "x-real-ip"))
  if (realIp) {
    return realIp
  }

  const forwarded = readHeaderValue(req, "x-forwarded-for")
  if (!forwarded) {
    return null
  }

  for (const segment of forwarded.split(",")) {
    const forwardedIp = normalizeIpCandidate(segment)
    if (forwardedIp) {
      return forwardedIp
    }
  }

  return null
}

export function shouldTrustProxyHeaders(req: RequestLike): boolean {
  if (process.env.TRUST_PROXY_HEADERS === "true") {
    return true
  }

  if (process.env.TRUST_PROXY_HEADERS === "false") {
    return false
  }

  if (process.env.NODE_ENV !== "production") {
    return false
  }

  const cloudflareRequestId = readHeaderValue(req, "cf-ray")
  if (typeof cloudflareRequestId === "string" && cloudflareRequestId.length > 0) {
    return true
  }

  const remoteAddress = normalizeIpCandidate(req.socket?.remoteAddress ?? req.ip)
  if (!isLoopbackOrPrivateIp(remoteAddress)) {
    return false
  }

  const hasForwardedChain = Boolean(
    readHeaderValue(req, "forwarded") ||
      readHeaderValue(req, "x-forwarded-for") ||
      readHeaderValue(req, "x-real-ip")
  )
  const hasProxyMetadata = Boolean(
    readHeaderValue(req, "x-forwarded-proto") ||
      readHeaderValue(req, "x-forwarded-host") ||
      readHeaderValue(req, "via")
  )

  return hasForwardedChain && hasProxyMetadata
}

export function getIP(req: RequestLike): string {
  if (shouldTrustProxyHeaders(req)) {
    const trustedForwardedIp = getTrustedForwardedIp(req)
    if (trustedForwardedIp) {
      return trustedForwardedIp
    }
  }

  const requestIp = normalizeIpCandidate(req.ip)
  if (requestIp) {
    return requestIp
  }

  const remoteAddress = normalizeIpCandidate(req.socket?.remoteAddress)
  if (remoteAddress) {
    return remoteAddress
  }

  if (process.env.NODE_ENV !== "production") {
    return "local-dev"
  }

  return "unknown"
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
  onError?: "allow" | "deny" | "memory-fallback"
}

interface LegacyRateLimitResult {
  isAllowed: boolean
  remaining: number
  resetAt: Date
  reset: number // Seconds until reset (for backward compatibility)
  retryAfter?: number // Seconds until retry (for backward compatibility)
}

export async function rateLimit(options: LegacyRateLimitOptions): Promise<LegacyRateLimitResult> {
  const { key, limit, windowSeconds = 60, onError = getDefaultRateLimitOnError() } = options
  
  const result = await checkRateLimit(key, {
    windowMs: windowSeconds * 1000,
    maxRequests: limit,
    keyPrefix: 'ratelimit:legacy',
    onError,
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
  windowSeconds: number = 60,
  onError: "allow" | "deny" | "memory-fallback" = "memory-fallback"
): Promise<RateLimitResult> {
  if (limit === 100 && windowSeconds === 60) {
    return apiRateLimiter(identifier)
  }

  const limiter = createRateLimiter({
    windowMs: windowSeconds * 1000,
    maxRequests: limit,
    keyPrefix: "ratelimit:api",
    onError,
    allowProductionMemoryFallback: true,
  })

  return limiter(identifier)
}

// ✅ Backward compatibility wrapper for checkExportRateLimit  
export async function checkExportRateLimit(identifier: string): Promise<RateLimitResult> {
  const limiter = createRateLimiter({
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 10, // 10 exports per minute
    keyPrefix: "ratelimit:export",
    onError: getDefaultRateLimitOnError(),
  })
  return limiter(identifier)
}
