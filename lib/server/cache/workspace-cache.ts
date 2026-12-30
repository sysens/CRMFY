import { createHash } from "crypto"

import { redis, withRedisOperationTimeout } from "../redis"
import { prisma } from "../db"
import { logger } from "../logger"
import type { Prisma } from "@prisma/client"
import type { Provider } from "@/lib/shared/prisma-enums"
import { buildConversationScopeWhere } from "@/lib/server/services/conversation-access-scope"
import { buildConversationSearchWhere } from "@/lib/server/inbox/search-query"

const CACHE_PREFIX = "cache:"
const DEFAULT_TTL = 300
const CACHE_KEYS_SET = "cache:keys:"
// Tag set'lar a'zolaridan biroz uzoqroq yashaydi; aks holda ular hech qachon tozalanmas edi.
const CACHE_KEYS_SET_TTL_BUFFER_SECONDS = 60
const CONTACT_IDENTITY_SELECT = {
  provider: true,
  username: true,
  phone: true,
  firstName: true,
  lastName: true,
} as const

// Circuit-breaker: har bir get/set oldidan PING yubormaymiz (round-trip ikki baravar
// oshardi). Operatsiya xato bersa Redis'ni REDIS_RETRY_INTERVAL davomida chetlab o'tamiz.
let redisAvailable = true
let lastRedisFailureAt = 0
const REDIS_RETRY_INTERVAL = 30000

function isRedisAvailable(): boolean {
  if (redisAvailable) return true
  if (Date.now() - lastRedisFailureAt >= REDIS_RETRY_INTERVAL) {
    // Yarim-ochiq holat: keyingi operatsiya Redis'ni qayta sinab ko'radi.
    redisAvailable = true
    return true
  }
  return false
}

function markRedisUnavailable(error: unknown, context: Record<string, unknown>, message: string) {
  if (redisAvailable) {
    logger.warn({ err: error, ...context }, `${message}; using database fallback`)
  }
  redisAvailable = false
  lastRedisFailureAt = Date.now()
}

/** Kesh kaliti uchun to'liq parametrlar to'plamining sha256 xeshi (qisqartirilmaydi). */
function hashCacheParams(params: Record<string, unknown>): string {
  const normalized = Object.keys(params)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      const value = params[key]
      acc[key] = value === undefined ? null : value
      return acc
    }, {})
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex")
}

interface CacheOptions {
  ttl?: number
  tags?: string[]
}

async function getCached<T>(key: string): Promise<T | null> {
  if (!isRedisAvailable()) return null

  try {
    const data = await withRedisOperationTimeout(
      redis.get(`${CACHE_PREFIX}${key}`),
      "workspace_cache_get"
    )
    // `0`/`false` ham to'g'ri keshlangan qiymat (masalan, unread-count = 0).
    if (data === null || data === undefined || data === "") return null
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
    markRedisUnavailable(error, { key }, "Cache get error")
    return null
  }
}

async function setCached<T>(key: string, data: T, options: CacheOptions = {}): Promise<void> {
  if (!isRedisAvailable()) return

  try {
    const { ttl = DEFAULT_TTL } = options
    const fullKey = `${CACHE_PREFIX}${key}`
    await withRedisOperationTimeout(
      redis.set(fullKey, JSON.stringify(data), { ex: ttl }),
      "workspace_cache_set"
    )

    const keyPrefix = key.split(":").slice(0, 2).join(":")
    const setKey = `${CACHE_KEYS_SET}${keyPrefix}`
    await withRedisOperationTimeout(
      Promise.all([
        redis.sadd(setKey, fullKey),
        redis.expire(setKey, ttl + CACHE_KEYS_SET_TTL_BUFFER_SECONDS),
      ]),
      "workspace_cache_sadd"
    )
  } catch (error) {
    markRedisUnavailable(error, { key }, "Redis set failed")
  }
}

async function invalidateCache(key: string): Promise<void> {
  if (!isRedisAvailable()) return

  try {
    await withRedisOperationTimeout(redis.del(`${CACHE_PREFIX}${key}`), "workspace_cache_del")
  } catch (error) {
    markRedisUnavailable(error, { key }, "Redis delete failed")
  }
}

async function invalidateCachePattern(pattern: string): Promise<void> {
  if (!isRedisAvailable()) return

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
    markRedisUnavailable(error, { pattern }, "Cache pattern invalidation failed")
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
  const restrictedScope = buildConversationScopeWhere({
    workspaceId: input.workspaceId,
    userId: input.userId,
    inboxRoutingMode: input.inboxRoutingMode ?? "per_user",
  })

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
  /** "Arxiv" ko'rinishi: faqat arxivlangan suhbatlar. */
  includeArchived?: boolean
  blockedOnly?: boolean
  q?: string
  userId?: string
  restrictToCurrentUser?: boolean
  inboxRoutingMode?: "per_user" | "centralized"
}

/**
 * Kesh kaliti BARCHA parametrlardan (foydalanuvchi scope'i, routing rejimi, cursor,
 * limit, filtrlar) to'liq sha256 xesh orqali quriladi. Avval base64 40 belgiga
 * qisqartirilardi — natijada admin va cheklangan operator, turli sahifalar bir xil
 * kalitni bo'lishib, operator adminning to'liq inbox'ini ko'rishi mumkin edi.
 */
function buildConversationListCacheParams(
  workspaceId: string,
  filters: ConversationCacheFilters,
  cursor: string | undefined,
  limit: number
): Record<string, unknown> {
  const restricted = Boolean(filters.restrictToCurrentUser && filters.userId)
  return {
    workspaceId,
    contactId: filters.contactId ?? null,
    dealId: filters.dealId ?? null,
    provider: filters.provider ?? null,
    unreadOnly: Boolean(filters.unreadOnly),
    includeArchived: Boolean(filters.includeArchived),
    blockedOnly: Boolean(filters.blockedOnly),
    q: filters.q ?? null,
    restricted,
    userId: restricted ? filters.userId ?? null : null,
    inboxRoutingMode: restricted ? filters.inboxRoutingMode ?? "per_user" : null,
    cursor: cursor ?? null,
    limit,
  }
}

export async function getCachedConversations(
  workspaceId: string,
  filters: ConversationCacheFilters,
  cursor?: string,
  limit: number = 50
) {
  const paramsHash = hashCacheParams(buildConversationListCacheParams(workspaceId, filters, cursor, limit))
  const cacheKey = `conversations:${workspaceId}:list:${paramsHash}`

  const cached = await getCached<Awaited<ReturnType<typeof fetchConversations>>>(cacheKey)
  if (cached) return cached

  const conversations = await fetchConversations(workspaceId, filters, cursor, limit)
  await setCached(cacheKey, conversations, { ttl: 15 })

  return conversations
}

/**
 * Ro'yxat bilan birga qaytariladigan meta ma'lumotlar (sanoqlar, provayderlar) uchun
 * qisqa muddatli kesh. `params` chaqiruvchining TO'LIQ scope'ini (userId, rejim,
 * filtrlar) o'z ichiga olishi shart. `conversations:{ws}` tegi orqali
 * `invalidateConversationsCache` bilan birga tozalanadi.
 */
export async function getCachedConversationListMeta<T>(
  workspaceId: string,
  params: Record<string, unknown>,
  loader: () => Promise<T>,
  ttlSeconds: number = 10
): Promise<T> {
  const cacheKey = `conversations:${workspaceId}:meta:${hashCacheParams({ workspaceId, ...params })}`

  const cached = await getCached<T>(cacheKey)
  if (cached !== null && cached !== undefined) return cached

  const value = await loader()
  await setCached(cacheKey, value, { ttl: ttlSeconds })
  return value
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
    blockedAt: filters.blockedOnly ? { not: null } : null,
    ...(!filters.blockedOnly && { archivedAt: filters.includeArchived ? { not: null } : null }),
    ...(filters.contactId && { contactId: filters.contactId }),
    ...(filters.dealId && { dealId: filters.dealId }),
    ...(filters.unreadOnly && { unreadCount: { gt: 0 } }),
    ...(filters.provider && { channelAccount: { provider: filters.provider } }),
    ...(filters.q && { AND: [buildConversationSearchWhere(filters.q)] }),
  }

  if (filters.restrictToCurrentUser && filters.userId) {
    Object.assign(
      where,
      buildConversationScopeWhere({
        workspaceId,
        userId: filters.userId,
        inboxRoutingMode: filters.inboxRoutingMode ?? "per_user",
      })
    )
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
      lead: { select: { id: true, title: true, deletedAt: true } },
      deal: { select: { id: true, title: true, deletedAt: true } },
      channelAccount: { select: { id: true, name: true, provider: true } },
      messages: {
        where: { deletedAt: null },
        take: 1,
        orderBy: { createdAt: "desc" },
        select: { id: true, text: true, mediaType: true, direction: true, status: true, createdAt: true },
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
