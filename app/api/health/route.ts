import { timingSafeEqual } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/server/logger"
import { getIP, rateLimit } from "@/lib/server/rate-limit"

export const dynamic = "force-dynamic"
export const revalidate = 0

function hasDetailedHealthAccess(request: NextRequest): boolean {
  const expectedSecret = process.env.HEALTHCHECK_SECRET
  if (!expectedSecret) {
    return false
  }

  const providedSecret = request.headers.get("x-health-secret")
  if (!providedSecret) {
    return false
  }

  const expectedBuffer = Buffer.from(expectedSecret)
  const providedBuffer = Buffer.from(providedSecret)
  if (expectedBuffer.length !== providedBuffer.length) {
    return false
  }

  return timingSafeEqual(expectedBuffer, providedBuffer)
}

interface HealthCheck {
  status: "healthy" | "degraded" | "unhealthy"
  latencyMs?: number
  error?: string
}

interface DependencyStatus {
  name: string
  check: () => Promise<HealthCheck>
}

const LATENCY_THRESHOLDS = {
  database: { warning: 300, critical: 1000 },
  redis: { warning: 100, critical: 500 },
  pusher: { warning: 500, critical: 2000 },
}

function isLocalHealthProbe(request: NextRequest): boolean {
  const ipAddress = getIP(request)
  return (
    ipAddress === "127.0.0.1" ||
    ipAddress === "::1" ||
    ipAddress === "::ffff:127.0.0.1"
  )
}

async function checkDatabase(): Promise<HealthCheck> {
  const [{ prisma, getCircuitBreakerStatus }] = await Promise.all([
    import("@/lib/server/db/client"),
  ])
  const cbStatus = getCircuitBreakerStatus()
  if (!cbStatus.canRetry) {
    return {
      status: "unhealthy",
      error: `Circuit breaker ${cbStatus.state} (${cbStatus.failures} failures)`
    }
  }

  const start = Date.now()
  try {
    await prisma.$queryRaw`SELECT 1`
    const latency = Date.now() - start
    let status: HealthCheck["status"] = "healthy"
    if (latency > LATENCY_THRESHOLDS.database.critical) status = "unhealthy"
    else if (latency > LATENCY_THRESHOLDS.database.warning) status = "degraded"
    return { status, latencyMs: latency }
  } catch (error) {
    logger.error({ err: error }, "Health check: Database failed")
    return { 
      status: "unhealthy", 
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : "Unknown error" 
    }
  }
}

async function checkRedis(): Promise<HealthCheck> {
  const [{ redis }] = await Promise.all([
    import("@/lib/server/redis"),
  ])
  const start = Date.now()
  try {
    await redis.ping()
    const latency = Date.now() - start
    let status: HealthCheck["status"] = "healthy"
    if (latency > LATENCY_THRESHOLDS.redis.critical) status = "degraded"
    else if (latency > LATENCY_THRESHOLDS.redis.warning) status = "degraded"
    return { status, latencyMs: latency }
  } catch (error) {
    logger.warn({ err: error }, "Health check: Redis unavailable (using DB fallback)")
    return { 
      status: "degraded", 
      latencyMs: Date.now() - start,
      error: "Redis unavailable - using database fallback" 
    }
  }
}

async function checkMemory(): Promise<HealthCheck> {
  const used = process.memoryUsage()
  const heapUsedMB = Math.round(used.heapUsed / 1024 / 1024)
  const heapTotalMB = Math.round(used.heapTotal / 1024 / 1024)
  const rssMB = Math.round(used.rss / 1024 / 1024)
  const usagePercent = (used.heapUsed / used.heapTotal) * 100
  
  let status: HealthCheck["status"] = "healthy"
  if (rssMB > 2048) status = "unhealthy"
  else if (rssMB > 1024) status = "degraded"
  else if (usagePercent > 98) status = "degraded"
  
  return { 
    status, 
    latencyMs: 0,
    error: `Heap: ${heapUsedMB}/${heapTotalMB}MB (${Math.round(usagePercent)}%), RSS: ${rssMB}MB`
  }
}

async function checkPusher(): Promise<HealthCheck> {
  const [{ getPusherInstance }] = await Promise.all([
    import("@/lib/server/pusher"),
  ])
  const pusher = getPusherInstance()
  if (!pusher) {
    return { status: "degraded", error: "Pusher not configured" }
  }
  
  const start = Date.now()
  try {
    await pusher.get({ path: "/channels" })
    const latency = Date.now() - start
    let status: HealthCheck["status"] = "healthy"
    if (latency > LATENCY_THRESHOLDS.pusher.critical) status = "degraded"
    else if (latency > LATENCY_THRESHOLDS.pusher.warning) status = "degraded"
    return { status, latencyMs: latency }
  } catch (error) {
    logger.warn({ err: error }, "Health check: Pusher failed")
    return { 
      status: "degraded",
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : "Unknown error" 
    }
  }
}

const dependencies: DependencyStatus[] = [
  { name: "database", check: checkDatabase },
  { name: "redis", check: checkRedis },
  { name: "memory", check: checkMemory },
  { name: "pusher", check: checkPusher },
]

export async function GET(request: NextRequest) {
  const startTime = Date.now()
  const hasDetailedAccess = hasDetailedHealthAccess(request)
  const isLocalProbe = isLocalHealthProbe(request)

  if (!hasDetailedAccess) {
    if (!isLocalProbe) {
      const ipAddress = getIP(request)
      const rateLimitResult = await rateLimit({
        key: `health:shallow:${ipAddress}`,
        limit: 60,
        windowSeconds: 60,
        onError: "deny",
      })

      if (!rateLimitResult.isAllowed) {
        return NextResponse.json(
          {
            error: "Too many requests",
            retryAfter: rateLimitResult.retryAfter ?? 60,
          },
          {
            status: 429,
            headers: {
              "Cache-Control": "no-store, no-cache, must-revalidate",
              ...(rateLimitResult.retryAfter
                ? { "Retry-After": String(rateLimitResult.retryAfter) }
                : {}),
            },
          }
        )
      }
    }

    return NextResponse.json(
      {
        status: "healthy",
        mode: "shallow",
        probe: isLocalProbe ? "local" : "public",
        timestamp: new Date().toISOString(),
        responseTimeMs: Date.now() - startTime,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    )
  }

  const checks: Record<string, HealthCheck> = {}

  const results = await Promise.allSettled(
    dependencies.map(async (dep) => ({
      name: dep.name,
      result: await dep.check(),
    }))
  )

  for (const result of results) {
    if (result.status === "fulfilled") {
      checks[result.value.name] = result.value.result
    } else {
      const name = "unknown"
      checks[name] = { 
        status: "unhealthy", 
        error: result.reason?.message || "Check failed" 
      }
    }
  }

  const allHealthy = Object.values(checks).every(c => c.status === "healthy")
  const anyUnhealthy = Object.values(checks).some(c => c.status === "unhealthy")
  
  let overallStatus: "healthy" | "degraded" | "unhealthy"
  if (allHealthy) overallStatus = "healthy"
  else if (anyUnhealthy) overallStatus = "unhealthy"
  else overallStatus = "degraded"

  const statusCode = overallStatus === "unhealthy" ? 503 : 200
  
  const basePayload = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    responseTimeMs: Date.now() - startTime,
  }

  return NextResponse.json(
    {
      ...basePayload,
      version: process.env.npm_package_version || "unknown",
      environment: process.env.NODE_ENV,
      uptime: Math.round(process.uptime()),
      checks,
    },
    {
      status: statusCode,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  )
}
