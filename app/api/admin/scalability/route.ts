import { NextRequest, NextResponse } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { canViewAnalyticsForAuth } from "@/lib/server/permissions"
import { getScalabilityMetrics } from "@/lib/server/scalability"
import { getLocalCacheStats } from "@/lib/server/redis"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!auth.user.isAdmin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 })
  }
  const canViewScalability = await canViewAnalyticsForAuth(auth)
  if (!canViewScalability) {
    return NextResponse.json({ error: "Missing permission: analytics:view" }, { status: 403 })
  }

  const metrics = await getScalabilityMetrics()
  const cacheStats = getLocalCacheStats()

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    health: {
      database: {
        primary: metrics.database.primaryConnected,
        replica: metrics.database.replicaConnected,
      },
      redis: metrics.cache.redisConnected,
    },
    scalability: {
      telegramSessions: metrics.telegramSessions,
      cache: {
        ...metrics.cache,
        localCacheSize: cacheStats.size,
        localCacheMaxSize: cacheStats.maxSize,
      },
      database: metrics.database,
    },
  })
})
