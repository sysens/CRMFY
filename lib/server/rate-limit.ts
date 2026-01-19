import { Ratelimit } from "@upstash/ratelimit"
import { redis } from "./redis"
import { RateLimitConfig } from "@/lib/constants"

interface RateLimitOptions {
  key: string
  limit: number
  windowSeconds: number
}

interface RateLimitResult {
  isAllowed: boolean
  remaining: number
  reset: number
  retryAfter: number
  success?: boolean
}

const defaultLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(100, "60 s"),
  analytics: true,
  prefix: "@upstash/ratelimit",
})

export async function rateLimit({ key, limit, windowSeconds }: RateLimitOptions): Promise<RateLimitResult> {
  const customLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
    prefix: "@upstash/ratelimit",
  })

  const { success, remaining, reset } = await customLimiter.limit(key)
  const retryAfter = Math.ceil((reset - Date.now()) / 1000)

  return {
    isAllowed: success,
    success,
    remaining,
    reset: retryAfter,
    retryAfter
  }
}

export async function checkRateLimit(identifier: string, limit?: number, windowSeconds?: number): Promise<RateLimitResult> {
  if (limit && windowSeconds) {
    return rateLimit({ key: identifier, limit, windowSeconds })
  }
  
  const { success, remaining, reset } = await defaultLimiter.limit(identifier)
  const retryAfter = Math.ceil((reset - Date.now()) / 1000)
  return {
    isAllowed: success,
    success,
    remaining,
    reset: retryAfter,
    retryAfter
  }
}

function isPrivateIP(ip: string): boolean {
  if (ip === "127.0.0.1" || ip === "::1") return true
  const parts = ip.split(".")
  if (parts.length !== 4) return false
  const first = parseInt(parts[0])
  const second = parseInt(parts[1])
  if (first === 10) return true
  if (first === 172 && second >= 16 && second <= 31) return true
  if (first === 192 && second === 168) return true
  return false
}

function isValidIPv4(ip: string): boolean {
  const parts = ip.split(".")
  if (parts.length !== 4) return false
  return parts.every(part => {
    const num = parseInt(part, 10)
    return !isNaN(num) && num >= 0 && num <= 255 && String(num) === part
  })
}

function isValidIPv6(ip: string): boolean {
  let cleanIp = ip
  if (cleanIp.startsWith("[") && cleanIp.endsWith("]")) {
    cleanIp = cleanIp.slice(1, -1)
  }
  
  if (cleanIp === "::") return true
  if (cleanIp === "::1") return true
  
  const doubleColonCount = (cleanIp.match(/::/g) || []).length
  if (doubleColonCount > 1) return false
  
  const parts = cleanIp.split(":")
  if (doubleColonCount === 0 && parts.length !== 8) return false
  if (doubleColonCount === 1 && parts.length > 8) return false
  
  const hexRegex = /^[0-9a-fA-F]{1,4}$/
  for (const part of parts) {
    if (part === "") continue
    if (!hexRegex.test(part)) return false
  }
  
  return true
}

function isValidIP(ip: string): boolean {
  return isValidIPv4(ip) || isValidIPv6(ip)
}

function isCloudflareRequest(req: Request): boolean {
  return req.headers.get("cf-ray") !== null || req.headers.get("cf-ipcountry") !== null
}

function isVercelRequest(req: Request): boolean {
  return req.headers.get("x-vercel-id") !== null || req.headers.get("x-vercel-deployment-url") !== null
}

export function getIP(req: Request): string {
  if (isCloudflareRequest(req)) {
    const cfConnectingIP = req.headers.get("cf-connecting-ip")
    if (cfConnectingIP && isValidIP(cfConnectingIP)) {
      return cfConnectingIP
    }
  }

  if (isVercelRequest(req)) {
    const vercelForwardedFor = req.headers.get("x-vercel-forwarded-for")
    if (vercelForwardedFor) {
      const firstIP = vercelForwardedFor.split(",")[0]?.trim()
      if (firstIP && isValidIP(firstIP) && !isPrivateIP(firstIP)) {
        return firstIP
      }
    }
    
    const realIP = req.headers.get("x-real-ip")
    if (realIP && isValidIP(realIP) && !isPrivateIP(realIP)) {
      return realIP
    }
  }

  const xForwardedFor = req.headers.get("x-forwarded-for")
  if (xForwardedFor) {
    const ips = xForwardedFor.split(",").map(ip => ip.trim())
    
    for (let i = ips.length - 1; i >= 0; i--) {
      const ip = ips[i]
      if (isValidIP(ip) && !isPrivateIP(ip)) {
        return ip
      }
    }
    
    const firstIP = ips[0]
    if (firstIP && isValidIP(firstIP) && !isPrivateIP(firstIP)) {
      return firstIP
    }
  }

  const realIP = req.headers.get("x-real-ip")
  if (realIP && isValidIP(realIP) && !isPrivateIP(realIP)) {
    return realIP
  }

  return "unknown"
}

export const rateLimiters = {
  login: { limit: 5, windowSeconds: 60 },
  register: { limit: 3, windowSeconds: 60 },
  forgotPassword: { limit: 3, windowSeconds: 300 },
  api: { limit: 100, windowSeconds: 60 },
  search: { limit: 30, windowSeconds: 60 },
  export: { limit: 2, windowSeconds: 3600 },
  bulk: { limit: 10, windowSeconds: 60 },
  upload: { limit: 20, windowSeconds: 60 },
  webhook: { limit: 200, windowSeconds: 60 },
}

export async function checkExportRateLimit(userId: string, workspaceId: string): Promise<RateLimitResult> {
  const key = `export:user:${userId}:ws:${workspaceId}`
  return rateLimit({
    key,
    limit: rateLimiters.export.limit,
    windowSeconds: rateLimiters.export.windowSeconds,
  })
}

export async function checkApiRateLimit(req: Request, type: keyof typeof rateLimiters = 'api'): Promise<RateLimitResult> {
  const ip = getIP(req)
  const config = rateLimiters[type]
  return rateLimit({
    key: `${type}:${ip}`,
    limit: config.limit,
    windowSeconds: config.windowSeconds
  })
}
