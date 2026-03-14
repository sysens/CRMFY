import { redis } from "../lib/server/redis"
import { prisma } from "../lib/server/db"
import { logger } from "../lib/server/logger"

interface WorkspaceWarmupWhereClause {
  OR?: Array<
    | { createdAt: { gte: Date } }
    | { deals: { some: { createdAt: { gte: Date } } } }
    | { contacts: { some: { createdAt: { gte: Date } } } }
  >
}

const WARMUP_CACHE_PREFIX = "cache:"
const PIPELINES_TTL = 1800
const STAGES_TTL = 1800
const LEAD_SOURCES_TTL = 600
const TEMPLATES_TTL = 300

interface WarmupStats {
  workspacesProcessed: number
  pipelinesCached: number
  stagesCached: number
  leadSourcesCached: number
  templatesCached: number
  errors: number
  durationMs: number
}

async function warmupPipelines(workspaceId: string): Promise<number> {
  const pipelines = await prisma.pipeline.findMany({
    where: { workspaceId, deletedAt: null },
    include: {
      stages: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  })
  
  const cacheKey = `${WARMUP_CACHE_PREFIX}pipelines:${workspaceId}`
  await redis.set(cacheKey, JSON.stringify(pipelines), { ex: PIPELINES_TTL })
  
  return pipelines.length
}

async function warmupStages(pipelineId: string): Promise<number> {
  const stages = await prisma.stage.findMany({
    where: { pipelineId, deletedAt: null },
    orderBy: { order: "asc" },
  })
  
  const cacheKey = `${WARMUP_CACHE_PREFIX}stages:${pipelineId}`
  await redis.set(cacheKey, JSON.stringify(stages), { ex: STAGES_TTL })
  
  return stages.length
}

async function warmupLeadSources(workspaceId: string): Promise<number> {
  const sources = await prisma.leadSource.findMany({
    where: { workspaceId },
    orderBy: { name: "asc" },
  })
  
  const cacheKey = `${WARMUP_CACHE_PREFIX}leadsources:${workspaceId}`
  await redis.set(cacheKey, JSON.stringify(sources), { ex: LEAD_SOURCES_TTL })
  
  return sources.length
}

async function warmupTemplates(workspaceId: string): Promise<number> {
  const templates = await prisma.inboxTemplate.findMany({
    where: { workspaceId },
    orderBy: { name: "asc" },
  })
  
  const cacheKey = `${WARMUP_CACHE_PREFIX}templates:${workspaceId}`
  await redis.set(cacheKey, JSON.stringify(templates), { ex: TEMPLATES_TTL })
  
  return templates.length
}

async function warmupWorkspace(workspaceId: string): Promise<{
  pipelines: number
  stages: number
  leadSources: number
  templates: number
}> {
  const results = {
    pipelines: 0,
    stages: 0,
    leadSources: 0,
    templates: 0,
  }
  
  const pipelines = await prisma.pipeline.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true },
  })
  
  results.pipelines = await warmupPipelines(workspaceId)
  
  for (const pipeline of pipelines) {
    results.stages += await warmupStages(pipeline.id)
  }
  
  results.leadSources = await warmupLeadSources(workspaceId)
  results.templates = await warmupTemplates(workspaceId)
  
  return results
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
    leadSourcesCached: 0,
    templatesCached: 0,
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
        stats.leadSourcesCached += results.leadSources
        stats.templatesCached += results.templates
        
        logger.debug({ workspaceId: workspace.id, results }, "Workspace cache warmed")
      } catch (error) {
        stats.errors++
        logger.error({ err: error, workspaceId: workspace.id }, "Failed to warm workspace cache")
      }
    }
    
    stats.durationMs = Date.now() - startTime
    
    logger.info({ stats }, "Cache warmup completed")
    
    await redis.set("cache:warmup:lastRun", JSON.stringify({
      timestamp: new Date().toISOString(),
      stats,
    }), { ex: 86400 })
    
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
  const data = await redis.get("cache:warmup:lastRun")
  if (!data) return { lastRun: null, stats: null }
  
  const parsed = JSON.parse(data as string)
  return {
    lastRun: parsed.timestamp,
    stats: parsed.stats,
  }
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
