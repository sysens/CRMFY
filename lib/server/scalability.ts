import { redis, mget, invalidateLocalCache, healthCheck } from "./redis"
import { prisma, getReadReplica, cachedQuery, invalidateCacheByTag, getConnectionMetrics } from "./db"
import { logger } from "./logger"
import { sessionManager } from "./telegram-session-manager"
import { PrismaClient } from "@prisma/client"

const DISTRIBUTED_LOCK_PREFIX = "lock:"
const CACHE_INVALIDATION_CHANNEL = "cache:invalidate"
const WORKSPACE_PARTITION_PREFIX = "ws:partition:"

export interface DistributedLock {
  key: string
  token: string
  ttlMs: number
}

export async function acquireLock(
  resource: string,
  ttlMs: number = 30000
): Promise<DistributedLock | null> {
  const key = `${DISTRIBUTED_LOCK_PREFIX}${resource}`
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`

  const acquired = await redis.set(key, token, { nx: true, px: ttlMs })

  if (acquired === "OK") {
    return { key, token, ttlMs }
  }

  return null
}

export async function releaseLock(lock: DistributedLock): Promise<boolean> {
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `
  const result = await redis.eval(script, [lock.key], [lock.token])
  return result === 1
}

export async function withLock<T>(
  resource: string,
  fn: () => Promise<T>,
  options: { ttlMs?: number; waitMs?: number; retryMs?: number } = {}
): Promise<T> {
  const { ttlMs = 30000, waitMs = 10000, retryMs = 100 } = options
  const startTime = Date.now()

  while (Date.now() - startTime < waitMs) {
    const lock = await acquireLock(resource, ttlMs)
    if (lock) {
      try {
        return await fn()
      } finally {
        await releaseLock(lock)
      }
    }
    await new Promise((resolve) => setTimeout(resolve, retryMs))
  }

  throw new Error(`Failed to acquire lock for ${resource} within ${waitMs}ms`)
}

export interface CacheInvalidationEvent {
  type: "tag" | "key" | "pattern"
  value: string
  timestamp: number
  source: string
}

const instanceId = `${process.pid}-${Date.now()}`

export async function publishCacheInvalidation(event: Omit<CacheInvalidationEvent, "timestamp" | "source">): Promise<void> {
  const fullEvent: CacheInvalidationEvent = {
    ...event,
    timestamp: Date.now(),
    source: instanceId,
  }

  await redis.publish(CACHE_INVALIDATION_CHANNEL, JSON.stringify(fullEvent))

  switch (event.type) {
    case "tag":
      await invalidateCacheByTag(event.value)
      break
    case "key":
      invalidateLocalCache(event.value)
      await redis.del(`qc:${event.value}`)
      break
    case "pattern":
      invalidateLocalCache(event.value)
      break
  }
}

export function createCacheInvalidator(workspaceId: string) {
  return {
    invalidateContacts: () => publishCacheInvalidation({ type: "tag", value: `contacts:${workspaceId}` }),
    invalidateDeals: () => publishCacheInvalidation({ type: "tag", value: `deals:${workspaceId}` }),
    invalidateTasks: () => publishCacheInvalidation({ type: "tag", value: `tasks:${workspaceId}` }),
    invalidatePipelines: () => publishCacheInvalidation({ type: "tag", value: `pipelines:${workspaceId}` }),
    invalidateConversations: () => publishCacheInvalidation({ type: "tag", value: `conversations:${workspaceId}` }),
    invalidateAll: () => publishCacheInvalidation({ type: "pattern", value: `*:${workspaceId}*` }),
  }
}

export interface WorkspacePartition {
  workspaceId: string
  shardKey: number
  createdAt: number
}

function computeShardKey(workspaceId: string, totalShards: number = 16): number {
  let hash = 0
  for (let i = 0; i < workspaceId.length; i++) {
    const char = workspaceId.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash
  }
  return Math.abs(hash) % totalShards
}

export async function getWorkspacePartition(workspaceId: string): Promise<WorkspacePartition> {
  const key = `${WORKSPACE_PARTITION_PREFIX}${workspaceId}`
  const cached = await redis.get<WorkspacePartition>(key)

  if (cached) return cached

  const partition: WorkspacePartition = {
    workspaceId,
    shardKey: computeShardKey(workspaceId),
    createdAt: Date.now(),
  }

  await redis.set(key, JSON.stringify(partition), { ex: 86400 })
  return partition
}

export async function getWorkspacesInPartition(shardKey: number): Promise<string[]> {
  const pattern = `${WORKSPACE_PARTITION_PREFIX}*`
  const keys = await scanKeys(pattern)
  
  if (keys.length === 0) return []

  const values = await mget<WorkspacePartition>(...keys)
  return values
    .filter((v): v is WorkspacePartition => v !== null && v.shardKey === shardKey)
    .map((v) => v.workspaceId)
}

async function scanKeys(pattern: string): Promise<string[]> {
  const keys: string[] = []
  let cursor = "0"

  do {
    const [nextCursor, batch] = await redis.scan(cursor, { match: pattern, count: 200 })
    if (batch?.length) {
      keys.push(...batch)
    }
    cursor = nextCursor
  } while (cursor !== "0")

  return keys
}

export interface CursorPaginationResult<T> {
  items: T[]
  nextCursor: string | null
  hasMore: boolean
}

export function encodeCursor(data: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(data)).toString("base64url")
}

export function decodeCursor<T>(cursor: string): T {
  return JSON.parse(Buffer.from(cursor, "base64url").toString("utf-8"))
}

export async function cursorPaginate<T extends { id: string; createdAt: Date }>(
  model: keyof PrismaClient,
  where: Record<string, unknown>,
  options: {
    cursor?: string
    limit?: number
    orderBy?: "asc" | "desc"
  } = {}
): Promise<CursorPaginationResult<T>> {
  const { cursor, limit = 50, orderBy = "desc" } = options
  const take = Math.min(limit, 100) + 1

  let cursorWhere = {}
  if (cursor) {
    const decoded = decodeCursor<{ id: string; createdAt: string }>(cursor)
    cursorWhere = {
      OR: [
        { createdAt: orderBy === "desc" ? { lt: new Date(decoded.createdAt) } : { gt: new Date(decoded.createdAt) } },
        {
          createdAt: new Date(decoded.createdAt),
          id: orderBy === "desc" ? { lt: decoded.id } : { gt: decoded.id },
        },
      ],
    }
  }

  const items = await (prisma as unknown as Record<string, unknown>)[model as string] as {
    findMany: (args: unknown) => Promise<T[]>
  }
  
  const results = await items.findMany({
    where: { ...where, ...cursorWhere },
    orderBy: [{ createdAt: orderBy }, { id: orderBy }],
    take,
  })

  const hasMore = results.length > limit
  const returnItems = hasMore ? results.slice(0, -1) : results

  let nextCursor: string | null = null
  if (hasMore && returnItems.length > 0) {
    const lastItem = returnItems[returnItems.length - 1]
    nextCursor = encodeCursor({
      id: lastItem.id,
      createdAt: lastItem.createdAt.toISOString(),
    })
  }

  return { items: returnItems, nextCursor, hasMore }
}

export async function readReplicaQuery<T>(
  queryFn: (client: PrismaClient) => Promise<T>,
  options: { cacheKey?: string; cacheTtl?: number; cacheTags?: string[] } = {}
): Promise<T> {
  const { cacheKey, cacheTtl = 60, cacheTags = [] } = options

  if (cacheKey) {
    return cachedQuery(cacheKey, () => queryFn(getReadReplica()), {
      ttl: cacheTtl,
      tags: cacheTags,
    })
  }

  return queryFn(getReadReplica())
}

export interface BulkOperationResult {
  total: number
  success: number
  failed: number
  errors: Array<{ index: number; error: string }>
}

export async function bulkCreate<T>(
  model: keyof PrismaClient,
  items: T[],
  options: { batchSize?: number; skipDuplicates?: boolean } = {}
): Promise<BulkOperationResult> {
  const { batchSize = 100, skipDuplicates = true } = options
  const result: BulkOperationResult = { total: items.length, success: 0, failed: 0, errors: [] }

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)

      try {
        const modelDelegate = (prisma as unknown as Record<string, unknown>)[model as string] as {
          createMany: (args: { data: T[]; skipDuplicates?: boolean }) => Promise<{ count: number }>
        }
      
      const created = await modelDelegate.createMany({
        data: batch,
        skipDuplicates,
      })
      result.success += created.count
    } catch (error) {
      result.failed += batch.length
      result.errors.push({
        index: i,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return result
}

export async function bulkUpdate<T extends { id: string }>(
  model: keyof PrismaClient,
  items: T[],
  options: { batchSize?: number; concurrency?: number } = {}
): Promise<BulkOperationResult> {
  const { batchSize = 50, concurrency = 5 } = options
  const result: BulkOperationResult = { total: items.length, success: 0, failed: 0, errors: [] }

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)
    const chunks: T[][] = []

    for (let j = 0; j < batch.length; j += concurrency) {
      chunks.push(batch.slice(j, j + concurrency))
    }

      for (const chunk of chunks) {
        const operations = chunk.map((item) => {
          const { id, ...data } = item
          const modelDelegate = (prisma as unknown as Record<string, unknown>)[model as string] as {
          update: (args: { where: { id: string }; data: Omit<T, "id"> }) => Promise<T>
        }
        return modelDelegate.update({ where: { id }, data: data as Omit<T, "id"> })
      })

      const results = await Promise.allSettled(operations)

      for (let k = 0; k < results.length; k++) {
        const r = results[k]
        if (r.status === "fulfilled") {
          result.success++
        } else {
          result.failed++
          result.errors.push({
            index: i + k,
            error: r.reason?.message || String(r.reason),
          })
        }
      }
    }
  }

  return result
}

export async function preloadWorkspaceData(workspaceId: string): Promise<void> {
    await Promise.all([
      cachedQuery(
        `pipelines:${workspaceId}`,
        () => prisma.pipeline.findMany({
          where: { workspaceId, deletedAt: null },
          include: { stages: { orderBy: { order: "asc" } } },
        }),
        { ttl: 300, tags: [`pipelines:${workspaceId}`] }
      ),
      cachedQuery(
        `customFields:${workspaceId}`,
        () => prisma.customFieldDefinition.findMany({
          where: { workspaceId },
          orderBy: { order: "asc" },
        }),
        { ttl: 300, tags: [`customFields:${workspaceId}`] }
      ),
      cachedQuery(
        `leadSources:${workspaceId}`,
        () => prisma.leadSource.findMany({
          where: { workspaceId, active: true },
        }),
        { ttl: 300, tags: [`leadSources:${workspaceId}`] }
      ),
    cachedQuery(
      `members:${workspaceId}`,
      () => prisma.workspaceMember.findMany({
        where: { workspaceId },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
      }),
      { ttl: 300, tags: [`members:${workspaceId}`] }
    ),
  ])

  logger.info({ workspaceId }, "Workspace data preloaded into cache")
}

export async function cleanupStaleData(workspaceId: string, options: {
  olderThanDays?: number
  dryRun?: boolean
} = {}): Promise<{ deletedCount: number; estimatedCount?: number }> {
  const { olderThanDays = 90, dryRun = false } = options
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  if (dryRun) {
    const estimatedCount = await prisma.auditLog.count({
      where: { workspaceId, createdAt: { lt: cutoffDate } },
    })
    return { deletedCount: 0, estimatedCount }
  }

  const deleted = await prisma.auditLog.deleteMany({
    where: { workspaceId, createdAt: { lt: cutoffDate } },
  })

  return { deletedCount: deleted.count }
}

export interface ScalabilityMetrics {
  /** null — bazadan o'qib bo'lmadi */
  telegramSessions: {
    total: number
    connected: number
    disconnected: number
  } | null
  cache: {
    redisConnected: boolean
  }
  database: {
    primaryConnected: boolean
    /** null — replika sozlanmagan */
    replicaConnected: boolean | null
    activeConnections: number
    idleConnections: number
  }
}

export async function getScalabilityMetrics(): Promise<ScalabilityMetrics> {
  const [sessions, database, redisConnected] = await Promise.all([
    sessionManager.getMetrics().catch(() => null),
    getConnectionMetrics(),
    healthCheck(),
  ])

  return {
    telegramSessions: sessions && {
      total: sessions.total_sessions,
      connected: sessions.valid_sessions,
      disconnected: sessions.invalid_sessions,
    },
    cache: { redisConnected },
    database: {
      primaryConnected: database.primary,
      replicaConnected: process.env.DATABASE_READ_REPLICA_URL ? database.replica : null,
      activeConnections: database.activeConnections ?? 0,
      idleConnections: database.idleConnections ?? 0,
    },
  }
}
