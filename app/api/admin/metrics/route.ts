import { NextRequest, NextResponse } from "next/server"
import { prisma, getCircuitBreakerStatus, getPoolConfig } from "@/lib/server/db"
import { healthCheck as isRedisReachable, redis } from "@/lib/server/redis"
import { getAuth } from "@/lib/server/auth"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await getAuth(request, { applyWorkspaceScope: false })
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (!auth.user.isAdmin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 })
  }

  const startTime = Date.now()

  const [
    dbStats,
    userCount,
    workspaceCount,
    dealCount,
    contactCount,
    taskCount,
    activeSessionCount,
    cacheStats,
    cacheConnected,
  ] = await Promise.all([
    prisma.$queryRaw<[{ version: string }]>`SELECT version()`,
    prisma.user.count(),
    prisma.workspace.count(),
    prisma.deal.count({ where: { deletedAt: null } }),
    prisma.contact.count({ where: { deletedAt: null } }),
    prisma.task.count({ where: { deletedAt: null } }),
    prisma.session.count({ where: { expiresAt: { gt: new Date() } } }),
    redis.get('cache:global:stats').catch(() => null),
    isRedisReachable(),
  ])

  const memoryUsage = process.memoryUsage()
  const poolConfig = getPoolConfig()
  const circuitBreaker = getCircuitBreakerStatus()

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    responseTimeMs: Date.now() - startTime,
    runtime: {
      nodeVersion: process.version,
      platform: process.platform,
      uptime: Math.round(process.uptime()),
      memory: {
        heapUsedMB: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        heapTotalMB: Math.round(memoryUsage.heapTotal / 1024 / 1024),
        rssMB: Math.round(memoryUsage.rss / 1024 / 1024),
        externalMB: Math.round(memoryUsage.external / 1024 / 1024),
        usagePercent: Math.round((memoryUsage.heapUsed / memoryUsage.heapTotal) * 100),
      },
    },
    database: {
      version: (dbStats as Array<{version: string}>)[0]?.version?.split(' ').slice(0, 2).join(' ') || 'unknown',
      pool: poolConfig,
      circuitBreaker,
      counts: {
        users: userCount,
        workspaces: workspaceCount,
        deals: dealCount,
        contacts: contactCount,
        tasks: taskCount,
        activeSessions: activeSessionCount,
      },
    },
    cache: {
      connected: cacheConnected,
      stats: cacheStats ?? null,
    },
  })
}
