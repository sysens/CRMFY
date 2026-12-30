import { redis } from "../lib/server/redis"
import { prisma } from "../lib/server/db"
import { logger } from "../lib/server/logger"
import { pipelineService } from "../lib/server/services/pipeline"

interface WorkspaceWarmupWhereClause {
  OR?: Array<
    | { createdAt: { gte: Date } }
    | { deals: { some: { createdAt: { gte: Date } } } }
    | { contacts: { some: { createdAt: { gte: Date } } } }
  >
}

interface WarmupStats {
  workspacesProcessed: number
  pipelinesCached: number
  stagesCached: number
  errors: number
  durationMs: number
}

/**
 * Ilova keshdan o'qiydigan kompaniya ro'yxati — voronkalar (bosqichlari bilan). Sahifa birinchi ochilgandagi
 * chaqiruvning o'zi ishlatiladi: aks holda standart voronkalarsiz ro'yxat keshlanib, ularning yaratilishini to'sardi.
 */
async function warmupWorkspace(workspaceId: string): Promise<{ pipelines: number; stages: number }> {
  const admin = await prisma.workspaceMember.findFirst({
    where: { workspaceId, role: "admin" },
    orderBy: { createdAt: "asc" },
    select: { user: { select: { id: true, name: true } }, workspace: { select: { name: true } } },
  })
  if (!admin) return { pipelines: 0, stages: 0 }

  const pipelines = await pipelineService.listWithDefault(
    workspaceId,
    admin.user.id,
    admin.user.name,
    admin.workspace.name
  )

  return {
    pipelines: pipelines.length,
    stages: pipelines.reduce((total, pipeline) => total + pipeline.stages.length, 0),
  }
}

export async function runCacheWarmup(options?: {
  workspaceIds?: string[]
  activeOnly?: boolean
  limit?: number
}): Promise<WarmupStats> {
  const startTime = Date.now()
  const stats: WarmupStats = {
    workspacesProcessed: 0,
    pipelinesCached: 0,
    stagesCached: 0,
    errors: 0,
    durationMs: 0,
  }
  
  logger.info({ options }, "Starting cache warmup")
  
  try {
    let workspaces: { id: string }[]
    
    if (options?.workspaceIds?.length) {
      workspaces = options.workspaceIds.map(id => ({ id }))
    } else {
      const where: WorkspaceWarmupWhereClause = {}
      
      if (options?.activeOnly) {
        const thirtyDaysAgo = new Date()
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
        
        where.OR = [
          { createdAt: { gte: thirtyDaysAgo } },
          { deals: { some: { createdAt: { gte: thirtyDaysAgo } } } },
          { contacts: { some: { createdAt: { gte: thirtyDaysAgo } } } },
        ]
      }
      
      workspaces = await prisma.workspace.findMany({
        where,
        select: { id: true },
        take: options?.limit || 100,
        orderBy: { createdAt: "desc" },
      })
    }
    
    logger.info({ count: workspaces.length }, "Found workspaces to warm up")
    
    for (const workspace of workspaces) {
      try {
        const results = await warmupWorkspace(workspace.id)
        
        stats.workspacesProcessed++
        stats.pipelinesCached += results.pipelines
        stats.stagesCached += results.stages
        
        logger.debug({ workspaceId: workspace.id, results }, "Workspace cache warmed")
      } catch (error) {
        stats.errors++
        logger.error({ err: error, workspaceId: workspace.id }, "Failed to warm workspace cache")
      }
    }
    
    stats.durationMs = Date.now() - startTime
    
    logger.info({ stats }, "Cache warmup completed")
    
    await redis.set("cache:warmup:lastRun", { timestamp: new Date().toISOString(), stats }, { ex: 86400 })
    
    return stats
  } catch (error) {
    stats.errors++
    stats.durationMs = Date.now() - startTime
    logger.error({ err: error, stats }, "Cache warmup failed")
    throw error
  }
}

export async function getWarmupStatus(): Promise<{
  lastRun: string | null
  stats: WarmupStats | null
}> {
  // Redis adapteri JSON obyektni o'zi parse qilib qaytaradi
  const data = await redis.get<{ timestamp: string; stats: WarmupStats }>("cache:warmup:lastRun")
  return { lastRun: data?.timestamp ?? null, stats: data?.stats ?? null }
}

if (require.main === module) {
  runCacheWarmup({ activeOnly: true, limit: 50 })
    .then(stats => {
      console.log("Cache warmup completed:", stats)
      process.exit(0)
    })
    .catch(error => {
      console.error("Cache warmup failed:", error)
      process.exit(1)
    })
}
