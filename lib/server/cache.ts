import { redis } from "./redis"
import { logger } from "./logger"

export const CACHE_TTL = {
  WORKSPACE: 3600,
  PIPELINES: 1800,
  USER: 3600,
  DASHBOARD: 300,
  CONTACTS: 600,
  DEALS: 600,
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

export async function getCached<T>(key: string): Promise<T | null> {
  try {
    const data = await redis.get<string>(key)
    return data ? JSON.parse(data) : null
  } catch (e) {
    logger.error({ err: e, key }, "Cache get error")
    return null
  }
}

export async function setCache(key: string, data: unknown, ttlSeconds: number = 3600, tags?: string[]): Promise<void> {
  try {
    await redis.set(key, JSON.stringify(data), { ex: ttlSeconds })
    
    if (tags?.length) {
      for (const tag of tags) {
        await redis.sadd(`${CACHE_TAGS_KEY}:${tag}`, key)
      }
    }
  } catch (e) {
    logger.error({ err: e, key }, "Cache set error")
  }
}

export async function invalidateCache(key: string): Promise<void> {
  try {
    await redis.del(key)
  } catch (e) {
    logger.error({ err: e, key }, "Cache invalidate error")
  }
}

export async function invalidateByPattern(pattern: string): Promise<number> {
  try {
    const keys = await redis.keys(pattern)
    if (keys.length === 0) return 0
    
    await redis.del(...keys)
    return keys.length
  } catch (e) {
    logger.error({ err: e, pattern }, "Cache invalidate by pattern error")
    return 0
  }
}

export async function invalidateByTag(tag: string): Promise<number> {
  try {
    const tagKey = `${CACHE_TAGS_KEY}:${tag}`
    const keys = await redis.smembers(tagKey)
    
    if (keys.length === 0) return 0
    
    await redis.del(...keys)
    await redis.del(tagKey)
    
    return keys.length
  } catch (e) {
    logger.error({ err: e, tag }, "Cache invalidate by tag error")
    return 0
  }
}

export async function invalidateWorkspaceCache(workspaceId: string): Promise<void> {
  await Promise.all([
    invalidateByPattern(`dashboard:stats:${workspaceId}:*`),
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
    invalidateByPattern(`dashboard:stats:${workspaceId}:*`),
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
    const cached = await redis.get<string>(cacheKey)
    
    if (cached) {
      const entry: SWRCacheEntry<T> = JSON.parse(cached)
      const now = Date.now()
      
      if (now < entry.staleAt) {
        return entry.data
      }
      
      if (now < entry.timestamp + (staleTtl * 1000)) {
        revalidateInBackground(cacheKey, entry, freshTtl, staleTtl, query, tags)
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
    await redis.set(key, JSON.stringify(entry), { ex: staleTtl })
    
    if (tags?.length) {
      for (const tag of tags) {
        await redis.sadd(`${CACHE_TAGS_KEY}:${tag}`, key)
      }
    }
  } catch (e) {
    logger.error({ err: e, key }, "SWR cache set error")
  }
}

const revalidatingKeys = new Set<string>()

function revalidateInBackground<T>(
  key: string,
  currentEntry: SWRCacheEntry<T>,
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
      .finally(() => revalidatingKeys.clear())
  }

export const cache = {
  get: getCached,
  set: setCache,
  del: invalidateCache,
  invalidatePattern: invalidateByPattern,
  invalidateTag: invalidateByTag,
}
