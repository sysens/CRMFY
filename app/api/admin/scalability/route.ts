import { NextRequest, NextResponse } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { getScalabilityMetrics, getQueryStats } from "@/lib/server/scalability"
import { healthCheck as dbHealthCheck } from "@/lib/server/db"
import { healthCheck as redisHealthCheck, getLocalCacheStats } from "@/lib/server/redis"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!auth.user.isAdmin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 })
  }
  const canViewScalability = await hasResourceActionForAuth(auth, "analytics", "view")
  if (!canViewScalability) {
    return NextResponse.json({ error: "Missing permission: analytics:view" }, { status: 403 })
  }

  const [scalabilityMetrics, dbHealth, redisHealth, cacheStats] = await Promise.all([
    getScalabilityMetrics(),
    dbHealthCheck(),
    redisHealthCheck(),
    Promise.resolve(getLocalCacheStats()),
  ])

  const queryStats = getQueryStats()
  const topQueries = Array.from(queryStats.entries())
    .sort((a, b) => b[1].avgMs - a[1].avgMs)
    .slice(0, 10)
    .map(([key, stats]) => ({ query: key, ...stats }))

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    health: {
      database: {
        primary: dbHealth.primary,
        replica: dbHealth.replica,
      },
      redis: redisHealth,
    },
    scalability: {
      telegramSessions: scalabilityMetrics.telegramSessions,
      cache: {
        ...scalabilityMetrics.cache,
        localCacheSize: cacheStats.size,
        localCacheMaxSize: cacheStats.maxSize,
      },
      database: scalabilityMetrics.database,
    },
    performance: {
      queryStats: scalabilityMetrics.queryStats,
      topSlowQueries: topQueries,
    },
  })
})
