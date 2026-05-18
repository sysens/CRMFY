import { redis, withRedisOperationTimeout } from "../redis"
import { prisma } from "../db"
import { logger } from "../logger"
import type { Prisma } from "@prisma/client"
import type { Provider } from "@/lib/shared/prisma-enums"

const CACHE_PREFIX = "cache:"
const DEFAULT_TTL = 300
const CACHE_KEYS_SET = "cache:keys:"
const CONTACT_IDENTITY_SELECT = {
  provider: true,
  username: true,
  phone: true,
  firstName: true,
  lastName: true,
} as const

let redisAvailable = true
let lastRedisCheck = 0
const REDIS_CHECK_INTERVAL = 30000

async function isRedisAvailable(): Promise<boolean> {
  const now = Date.now()
  if (now - lastRedisCheck < REDIS_CHECK_INTERVAL && !redisAvailable) {
    return false
  }
  
  try {
    await withRedisOperationTimeout(redis.ping(), "workspace_cache_ping")
    redisAvailable = true
    lastRedisCheck = now
    return true
  } catch (error) {
    redisAvailable = false
    lastRedisCheck = now
    logger.warn({ err: error }, "Redis unavailable, using database fallback")
    return false
  }
}

interface CacheOptions {
  ttl?: number
  tags?: string[]
}

async function getCached<T>(key: string): Promise<T | null> {
  if (!await isRedisAvailable()) return null
  
  try {
    const data = await withRedisOperationTimeout(
      redis.get(`${CACHE_PREFIX}${key}`),
      "workspace_cache_get"
    )
    if (!data) return null
    if (typeof data === "object") return data as T
    if (typeof data === "string") {
      try {
        return JSON.parse(data) as T
      } catch {
        return data as T
      }
    }
    return data as T
  } catch (error) {
    logger.error({ err: error, key }, "Cache get error")
    return null
  }
}

async function setCached<T>(key: string, data: T, options: CacheOptions = {}): Promise<void> {
  if (!await isRedisAvailable()) return
  
  try {
    const { ttl = DEFAULT_TTL } = options
    const fullKey = `${CACHE_PREFIX}${key}`
    await withRedisOperationTimeout(
      redis.set(fullKey, JSON.stringify(data), { ex: ttl }),
      "workspace_cache_set"
    )
    
    const keyPrefix = key.split(":").slice(0, 2).join(":")
    await withRedisOperationTimeout(
      redis.sadd(`${CACHE_KEYS_SET}${keyPrefix}`, fullKey),
      "workspace_cache_sadd"
    )
  } catch (error) {
    logger.warn({ err: error, key }, "Redis set failed")
    redisAvailable = false
  }
}

async function invalidateCache(key: string): Promise<void> {
  if (!await isRedisAvailable()) return
  
  try {
    await withRedisOperationTimeout(redis.del(`${CACHE_PREFIX}${key}`), "workspace_cache_del")
  } catch (error) {
    logger.warn({ err: error, key }, "Redis delete failed")
    redisAvailable = false
  }
}

async function invalidateCachePattern(pattern: string): Promise<void> {
  if (!await isRedisAvailable()) return
  
  const keyPrefix = pattern.replace(":*", "")
  const setKey = `${CACHE_KEYS_SET}${keyPrefix}`
  
  try {
    const keys = await withRedisOperationTimeout(redis.smembers(setKey), "workspace_cache_smembers")
    if (keys && keys.length > 0) {
      const pipeline = redis.pipeline()
      for (const key of keys) {
        pipeline.del(key as string)
      }
      pipeline.del(setKey)
      await withRedisOperationTimeout(pipeline.exec(), "workspace_cache_pipeline_exec")
    }
  } catch (error) {
    logger.warn({ err: error, pattern }, "Cache pattern invalidation failed")
    redisAvailable = false
  }
}

export async function getCachedPipelines(workspaceId: string) {
  const cacheKey = `pipelines:${workspaceId}`
  
  const cached = await getCached<Awaited<ReturnType<typeof fetchPipelines>>>(cacheKey)
  if (cached) return cached

  const pipelines = await fetchPipelines(workspaceId)
  await setCached(cacheKey, pipelines, { ttl: 300 })
  
  return pipelines
}

async function fetchPipelines(workspaceId: string) {
  return prisma.pipeline.findMany({
    where: { workspaceId, deletedAt: null },
    include: {
      stages: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  })
}

export async function invalidatePipelinesCache(workspaceId: string) {
  await invalidateCache(`pipelines:${workspaceId}`)
}

export async function getCachedStages(pipelineId: string) {
  const cacheKey = `stages:${pipelineId}`
  
  const cached = await getCached<Awaited<ReturnType<typeof fetchStages>>>(cacheKey)
  if (cached) return cached

  const stages = await fetchStages(pipelineId)
  await setCached(cacheKey, stages, { ttl: 300 })
  
  return stages
}

async function fetchStages(pipelineId: string) {
  return prisma.stage.findMany({
    where: { pipelineId, deletedAt: null },
    orderBy: { order: "asc" },
  })
}

export async function invalidateStagesCache(pipelineId: string) {
  await invalidateCache(`stages:${pipelineId}`)
}

export async function getCachedTemplates(workspaceId: string) {
  const cacheKey = `templates:${workspaceId}`
  
  const cached = await getCached<Awaited<ReturnType<typeof fetchTemplates>>>(cacheKey)
  if (cached) return cached

  const templates = await fetchTemplates(workspaceId)
  await setCached(cacheKey, templates, { ttl: 300 })
  
  return templates
}

async function fetchTemplates(workspaceId: string) {
  return prisma.inboxTemplate.findMany({
    where: { workspaceId },
    orderBy: { name: "asc" },
  })
}

export async function invalidateTemplatesCache(workspaceId: string) {
  await invalidateCache(`templates:${workspaceId}`)
}

export async function getCachedLeadSources(workspaceId: string) {
  const cacheKey = `leadsources:${workspaceId}`
  
  const cached = await getCached<Awaited<ReturnType<typeof fetchLeadSources>>>(cacheKey)
  if (cached) return cached

  const sources = await fetchLeadSources(workspaceId)
  await setCached(cacheKey, sources, { ttl: 600 })
  
  return sources
}

async function fetchLeadSources(workspaceId: string) {
  return prisma.leadSource.findMany({
    where: { workspaceId },
    orderBy: { name: "asc" },
  })
}

export async function invalidateLeadSourcesCache(workspaceId: string) {
  await invalidateCache(`leadsources:${workspaceId}`)
}

export async function invalidateAllWorkspaceCache(workspaceId: string) {
  await Promise.all([
    invalidatePipelinesCache(workspaceId),
    invalidateTemplatesCache(workspaceId),
    invalidateLeadSourcesCache(workspaceId),
    invalidateUniversitiesCache(workspaceId),
    invalidateConversationsCache(workspaceId),
  ])
}

interface UnreadConversationCountInput {
  workspaceId: string
  userId: string
  canViewAll: boolean
  inboxRoutingMode?: "per_user" | "centralized"
}

function buildUnreadConversationCountWhere(input: UnreadConversationCountInput): Prisma.ConversationWhereInput {
  const restrictedScope =
    input.inboxRoutingMode === "centralized"
      ? {
          OR: [
            { assignedUserId: input.userId },
            { lead: { ownerId: input.userId } },
            { contact: { ownerId: input.userId } },
          ],
        }
      : {
          OR: [
            { assignedUserId: input.userId },
            {
              AND: [
                { assignedUserId: null },
                {
                  channelAccount: {
                    OR: [
                      { userId: input.userId },
                      {
                        members: {
                          some: {
                            workspaceId: input.workspaceId,
                            userId: input.userId,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }

  return {
    workspaceId: input.workspaceId,
    unreadCount: { gt: 0 },
    deletedAt: null,
    archivedAt: null,
    blockedAt: null,
    ...(!input.canViewAll ? restrictedScope : {}),
  }
}

async function fetchUnreadConversationCount(input: UnreadConversationCountInput): Promise<number> {
  return prisma.conversation.count({
    where: buildUnreadConversationCountWhere(input),
  })
}

export async function getCachedUnreadConversationCount(input: UnreadConversationCountInput): Promise<number> {
  const scopeKey = input.canViewAll ? "all" : `user:${input.userId}:${input.inboxRoutingMode ?? "per_user"}`
  const cacheKey = `unread-count:${input.workspaceId}:${scopeKey}`

  const cached = await getCached<number>(cacheKey)
  if (cached !== null) {
    return cached
  }

  const count = await fetchUnreadConversationCount(input)
  await setCached(cacheKey, count, { ttl: 10 })
  return count
}

export async function getCachedUniversities(workspaceId: string) {
  const cacheKey = `universities:${workspaceId}`

  const cached = await getCached<Awaited<ReturnType<typeof fetchUniversities>>>(cacheKey)
  if (cached) return cached

  const universities = await fetchUniversities(workspaceId)
  await setCached(cacheKey, universities, { ttl: 600 })

  return universities
}

async function fetchUniversities(workspaceId: string) {
  return prisma.university.findMany({
    where: { workspaceId, isActive: true },
    include: {
      faculties: { orderBy: { name: "asc" } },
      programs: {
        where: { isActive: true },
        include: { faculty: true },
        orderBy: [{ name: "asc" }],
      },
    },
    orderBy: { name: "asc" },
  })
}

export async function invalidateUniversitiesCache(workspaceId: string) {
  await invalidateCache(`universities:${workspaceId}`)
}

interface ConversationCacheFilters {
  contactId?: string
  dealId?: string
  provider?: Provider
  unreadOnly?: boolean
  includeArchived?: boolean
  userId?: string
  restrictToCurrentUser?: boolean
  inboxRoutingMode?: "per_user" | "centralized"
}

export async function getCachedConversations(
  workspaceId: string,
  filters: ConversationCacheFilters,
  cursor?: string,
  limit: number = 50
) {
  const filterHash = JSON.stringify({ ...filters, cursor, limit })
  const cacheKey = `conversations:${workspaceId}:${Buffer.from(filterHash).toString("base64").slice(0, 40)}`

  const cached = await getCached<Awaited<ReturnType<typeof fetchConversations>>>(cacheKey)
  if (cached) return cached

  const conversations = await fetchConversations(workspaceId, filters, cursor, limit)
  await setCached(cacheKey, conversations, { ttl: 15 })

  return conversations
}

async function fetchConversations(
  workspaceId: string,
  filters: ConversationCacheFilters,
  cursor?: string,
  limit: number = 50
) {
  const where: Prisma.ConversationWhereInput = {
    workspaceId,
    deletedAt: null,
    blockedAt: null,
    ...(!filters.includeArchived && { archivedAt: null }),
    ...(filters.contactId && { contactId: filters.contactId }),
    ...(filters.dealId && { dealId: filters.dealId }),
    ...(filters.unreadOnly && { unreadCount: { gt: 0 } }),
    ...(filters.provider && { channelAccount: { provider: filters.provider } }),
  }

  if (filters.restrictToCurrentUser && filters.userId) {
    // Centralized rejimda: faqat operator'ga biriktirilgan suhbatlar
    if (filters.inboxRoutingMode === "centralized") {
      where.OR = [
        { assignedUserId: filters.userId },
        { lead: { ownerId: filters.userId } },
        { contact: { ownerId: filters.userId } },
      ]
    } else {
      where.OR = [
        { assignedUserId: filters.userId },
        {
          AND: [
            { assignedUserId: null },
            {
              channelAccount: {
                OR: [
                  { userId: filters.userId },
                  {
                    members: {
                      some: {
                        workspaceId,
                        userId: filters.userId,
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ]
    }
  }

  const conversations = await prisma.conversation.findMany({
    where,
    take: limit + 1,
    cursor: cursor ? { id: cursor } : undefined,
    skip: cursor ? 1 : 0,
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    include: {
      contact: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          avatarUrl: true,
          identities: {
            select: CONTACT_IDENTITY_SELECT,
          },
        },
      },
      deal: { select: { id: true, title: true } },
      channelAccount: { select: { id: true, name: true, provider: true } },
      messages: {
        take: 1,
        orderBy: { createdAt: "desc" },
        select: { id: true, text: true, direction: true, createdAt: true },
      },
    },
  })

  const hasMore = conversations.length > limit
  const data = hasMore ? conversations.slice(0, -1) : conversations
  const nextCursor = hasMore ? data[data.length - 1]?.id : null

  return { conversations: data, nextCursor, hasMore }
}

export async function invalidateConversationsCache(workspaceId: string) {
  await Promise.all([
    invalidateCachePattern(`conversations:${workspaceId}:*`),
    invalidateCachePattern(`unread-count:${workspaceId}:*`),
  ])
}
