import { redis } from "./redis"
import { logger } from "./logger"

// Time conversion constants - improves readability and maintainability
const SECONDS_IN_MINUTE = 60
const MINUTES_IN_HOUR = 60
const SECONDS_IN_HOUR = SECONDS_IN_MINUTE * MINUTES_IN_HOUR
const REDIS_CACHE_TIMEOUT_MS = Number(process.env.REDIS_CACHE_TIMEOUT_MS || "800")

/** Umumiy cache default TTL (sekund) — kattaroq = Redis SET/GET kamroq, ma’lumot uzoqroq yangilanadi */
export const CACHE_DEFAULT_TTL_SECONDS = 2 * SECONDS_IN_HOUR

/**
 * Cache TTL (Time To Live) values in seconds
 * - WORKSPACE: 1 hour - workspace data changes infrequently
 * - PIPELINES: 30 minutes - pipeline configuration is relatively stable
 * - USER: 1 hour - user data rarely changes during a session
 * - DASHBOARD: 5 minutes - dashboard stats need frequent updates
 * - CONTACTS: 10 minutes - balance between freshness and performance
 * - DEALS: 10 minutes - balance between freshness and performance
 */
export const CACHE_TTL = {
  WORKSPACE: SECONDS_IN_HOUR,
  PIPELINES: 30 * SECONDS_IN_MINUTE,
  USER: SECONDS_IN_HOUR,
  DASHBOARD: 5 * SECONDS_IN_MINUTE,
  CONTACTS: 10 * SECONDS_IN_MINUTE,
  DEALS: 10 * SECONDS_IN_MINUTE,
}

export const CACHE_KEYS = {
  dashboard: (workspaceId: string) => `dashboard:stats:${workspaceId}`,
  pipelines: (workspaceId: string) => `pipelines:${workspaceId}`,
  contact: (id: string) => `contact:${id}`,
  deal: (id: string) => `deal:${id}`,
  workspace: (id: string) => `workspace:${id}`,
  user: (id: string) => `user:${id}`,
}

const CACHE_TAGS_KEY = "cache:tags"

async function withRedisTimeout<T>(operation: Promise<T>, operationName: string): Promise<T> {
  let timeoutHandle: NodeJS.Timeout | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error(`redis_cache_${operationName}_timeout`))
    }, REDIS_CACHE_TIMEOUT_MS)
  })

  try {
    return await Promise.race([operation, timeoutPromise])
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

export async function getCached<T>(key: string): Promise<T | null> {
  try {
    const data = await withRedisTimeout(redis.get(key), "get")
    if (!data) return null
    
    if (typeof data === "object" && data !== null) {
      return data as T
    }
    
    if (typeof data === "string") {
      if (data === "[object Object]" || data.startsWith("[object ")) {
        logger.warn({ key }, "Invalid cached value detected, removing")
        await redis.del(key)
        return null
      }
      try {
        return JSON.parse(data) as T
      } catch {
        logger.warn({ key, data: data.substring(0, 100) }, "Failed to parse cached value, removing")
        await redis.del(key)
        return null
      }
    }
    return data as T
  } catch (e) {
    logger.error({ err: e, key }, "Cache get error")
    return null
  }
}

export async function setCache(key: string, data: unknown, ttlSeconds: number = CACHE_DEFAULT_TTL_SECONDS, tags?: string[]): Promise<void> {
  try {
    await withRedisTimeout(redis.set(key, JSON.stringify(data), { ex: ttlSeconds }), "set")
    
    if (tags?.length) {
      for (const tag of tags) {
        await withRedisTimeout(redis.sadd(`${CACHE_TAGS_KEY}:${tag}`, key), "sadd")
      }
    }
  } catch (e) {
    logger.error({ err: e, key }, "Cache set error")
  }
}

export async function invalidateCache(key: string): Promise<void> {
  try {
    await withRedisTimeout(redis.del(key), "del")
  } catch (e) {
    logger.error({ err: e, key }, "Cache invalidate error")
  }
}

export async function invalidateByPattern(pattern: string): Promise<number> {
  try {
    const keys = await scanKeys(pattern)
    if (keys.length === 0) return 0
    
    await withRedisTimeout(redis.del(...keys), "del_pattern")
    return keys.length
  } catch (e) {
    logger.error({ err: e, pattern }, "Cache invalidate by pattern error")
    return 0
  }
}

async function scanKeys(pattern: string): Promise<string[]> {
  const keys: string[] = []
  let cursor = "0"

  do {
    const [nextCursor, batch] = await withRedisTimeout(
      redis.scan(cursor, { match: pattern, count: 200 }),
      "scan"
    )
    if (batch?.length) {
      keys.push(...batch)
    }
    cursor = nextCursor
  } while (cursor !== "0")

  return keys
}

export async function invalidateByTag(tag: string): Promise<number> {
  try {
    const tagKey = `${CACHE_TAGS_KEY}:${tag}`
    const keys = await withRedisTimeout(redis.smembers(tagKey), "smembers")
    
    if (keys.length === 0) return 0
    
    await withRedisTimeout(redis.del(...keys), "del_tag_keys")
    await withRedisTimeout(redis.del(tagKey), "del_tag")
    
    return keys.length
  } catch (e) {
    logger.error({ err: e, tag }, "Cache invalidate by tag error")
    return 0
  }
}

/**
 * Dashboard/analitika keshining workspace darajasidagi versiyasi.
 *
 * Kesh kalitlari shu versiyani o'z ichiga oladi; ma'lumot o'zgarganda
 * SCAN MATCH bilan kalitlarni qidirish o'rniga versiya INCR qilinadi —
 * eski yozuvlar o'z TTL'i bilan tabiiy ravishda tugaydi.
 */
export function dashboardCacheVersionKey(workspaceId: string): string {
  return `dashboard:ver:${workspaceId}`
}

export async function getDashboardCacheVersion(workspaceId: string): Promise<number> {
  try {
    const raw = await withRedisTimeout(
      redis.get<string | number>(dashboardCacheVersionKey(workspaceId)),
      "dashboard_version_get"
    )
    const parsed = Number(raw ?? 0)
    return Number.isFinite(parsed) ? parsed : 0
  } catch (e) {
    logger.error({ err: e, workspaceId }, "Dashboard cache version read error")
    return 0
  }
}

export async function bumpDashboardCacheVersion(workspaceId: string): Promise<void> {
  try {
    await withRedisTimeout(redis.incr(dashboardCacheVersionKey(workspaceId)), "dashboard_version_incr")
  } catch (e) {
    logger.error({ err: e, workspaceId }, "Dashboard cache version bump error")
  }
}

export async function invalidateWorkspaceCache(workspaceId: string): Promise<void> {
  await Promise.all([
    bumpDashboardCacheVersion(workspaceId),
    invalidateByPattern(`pipelines:${workspaceId}:*`),
    invalidateCache(`workspace:${workspaceId}`),
  ])
}

export async function invalidateContactCache(contactId: string): Promise<void> {
  await invalidateCache(`contact:${contactId}`)
}

export async function invalidateDealCache(dealId: string, workspaceId: string): Promise<void> {
  await Promise.all([
    invalidateCache(`deal:${dealId}`),
    // Dashboard statistikasi (yutilgan bitimlar va boshqa kartalar) darhol
    // yangilanishi uchun workspace kesh versiyasini oshiramiz.
    bumpDashboardCacheVersion(workspaceId),
  ])
}

export async function withCache<T>(key: string, ttl: number, query: () => Promise<T>, tags?: string[]): Promise<T> {
  const cached = await getCached<T>(key)
  if (cached) return cached

  const data = await query()
  await setCache(key, data, ttl, tags)
  return data
}

interface SWRCacheEntry<T> {
  data: T
  timestamp: number
  staleAt: number
}

export async function withSWRCache<T>(
  key: string, 
  options: {
    freshTtl: number
    staleTtl: number
    tags?: string[]
  },
  query: () => Promise<T>
): Promise<T> {
  const { freshTtl, staleTtl, tags } = options
  const cacheKey = `swr:${key}`
  
    try {
      const cached = await withRedisTimeout(redis.get<string>(cacheKey), "swr_get")
      
      if (cached) {
        let entry: SWRCacheEntry<T>
        try {
          entry = typeof cached === 'string' ? JSON.parse(cached) : cached as SWRCacheEntry<T>
        } catch (parseErr) {
          logger.warn({ key, err: parseErr }, "SWR cache parse error, invalidating")
          await withRedisTimeout(redis.del(cacheKey), "swr_del_parse")
          throw parseErr
        }
        const now = Date.now()
      
      if (now < entry.staleAt) {
        return entry.data
      }
      
      if (now < entry.timestamp + (staleTtl * 1000)) {
        revalidateInBackground(cacheKey, freshTtl, staleTtl, query, tags)
        return entry.data
      }
    }
  } catch (e) {
    logger.warn({ err: e, key }, "SWR cache get error, fetching fresh")
  }

  const data = await query()
  await setSWRCache(cacheKey, data, freshTtl, staleTtl, tags)
  return data
}

async function setSWRCache<T>(
  key: string, 
  data: T, 
  freshTtl: number, 
  staleTtl: number,
  tags?: string[]
): Promise<void> {
  const entry: SWRCacheEntry<T> = {
    data,
    timestamp: Date.now(),
    staleAt: Date.now() + (freshTtl * 1000),
  }
  
  try {
    await withRedisTimeout(redis.set(key, JSON.stringify(entry), { ex: staleTtl }), "swr_set")
    
    if (tags?.length) {
      for (const tag of tags) {
        await withRedisTimeout(redis.sadd(`${CACHE_TAGS_KEY}:${tag}`, key), "swr_sadd")
      }
    }
  } catch (e) {
    logger.error({ err: e, key }, "SWR cache set error")
  }
}

const revalidatingKeys = new Set<string>()

function revalidateInBackground<T>(
  key: string,
  freshTtl: number,
  staleTtl: number,
  query: () => Promise<T>,
  tags?: string[]
): void {
  if (revalidatingKeys.has(key)) return
  
  revalidatingKeys.add(key)
  
    query()
      .then(data => setSWRCache(key, data, freshTtl, staleTtl, tags))
      .catch(e => logger.error({ err: e, key }, "SWR background revalidation failed"))
      .finally(() => revalidatingKeys.delete(key))
  }

export const cache = {
  get: getCached,
  set: setCache,
  del: invalidateCache,
  invalidatePattern: invalidateByPattern,
  invalidateTag: invalidateByTag,
}
