import { logger } from "../logger"
import { redis, getWithCache, setWithCache, deleteWithCache } from "../redis"

interface QueryCacheOptions {
  ttl?: number
  tags?: string[]
  skipCache?: boolean
}

const QUERY_CACHE_PREFIX = "qc:"
const CACHE_TAG_PREFIX = "ct:"
const DEFAULT_QUERY_CACHE_TTL = 60

export const CACHE_STRATEGIES = {
  conversations: { ttl: 30, staleWhileRevalidate: 10 },
  unreadCount: { ttl: 15, staleWhileRevalidate: 5 },
  
  // Qisqa: kanal servislari (Telegram, WhatsApp, telefoniya...) kontaktni keshni tozalamasdan yaratadi
  contacts: { ttl: 30, staleWhileRevalidate: 10 },
  deals: { ttl: 30, staleWhileRevalidate: 10 },
  tasks: { ttl: 180, staleWhileRevalidate: 30 },
  
  pipelines: { ttl: 3600, staleWhileRevalidate: 300 },
  customFieldDefinitions: { ttl: 3600, staleWhileRevalidate: 300 },
  workspaceSettings: { ttl: 1800, staleWhileRevalidate: 120 },
  leadSources: { ttl: 3600, staleWhileRevalidate: 300 },
}

export async function cachedQuery<T>(
  key: string,
  queryFn: () => Promise<T>,
  options: QueryCacheOptions = {}
): Promise<T> {
  const { ttl = DEFAULT_QUERY_CACHE_TTL, tags = [], skipCache = false } = options

  if (skipCache) {
    return queryFn()
  }

  const cacheKey = `${QUERY_CACHE_PREFIX}${key}`
  const cached = await getWithCache<T>(cacheKey)

  if (cached !== null) {
    return cached
  }

  const result = await queryFn()

  if (result !== null && result !== undefined) {
    try {
      // Teg avval yoziladi: tegsiz qolgan yozuvni keyin tozalab bo'lmaydi
      await Promise.all(tags.map((tag) => redis.sadd(`${CACHE_TAG_PREFIX}${tag}`, cacheKey)))
      await setWithCache(cacheKey, result, { ex: ttl })
    } catch (err) {
      logger.warn({ err, cacheKey }, "Query cache write failed")
    }
  }

  return result
}

export async function invalidateCacheByTag(tag: string): Promise<void> {
  const tagKey = `${CACHE_TAG_PREFIX}${tag}`

  try {
    const keys = await redis.smembers(tagKey)

    if (keys && keys.length > 0) {
      const pipeline = redis.pipeline()
      for (const key of keys) {
        pipeline.del(key as string)
      }
      pipeline.del(tagKey)
      await pipeline.exec()
    }
  } catch (err) {
    // Ma'lumot bazaga yozib bo'lingan: Redis uzilishi so'rovni xatoga aylantirmasin
    logger.error({ err, tag }, "Query cache invalidation failed")
  }
}

export async function invalidateCacheByKeys(...keys: string[]): Promise<void> {
  const fullKeys = keys.map((k) => `${QUERY_CACHE_PREFIX}${k}`)
  await Promise.all(fullKeys.map((k) => deleteWithCache(k)))
}

export function getCacheKey(entity: string, workspaceId: string, ...parts: string[]): string {
  return [entity, workspaceId, ...parts].join(":")
}

export async function invalidateEntityCache(entity: string, workspaceId: string): Promise<void> {
  await invalidateCacheByTag(`${entity}:${workspaceId}`)
}
