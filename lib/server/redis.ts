import { Redis } from "@upstash/redis"
import { logger } from "./logger"

let redisInstance: Redis | null = null
let redisHealthy = true
let lastHealthCheck = 0
const HEALTH_CHECK_INTERVAL = 30000

function getRedis(): Redis {
  if (redisInstance) return redisInstance

  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN

  if (!url || !token) {
    throw new Error("Redis configuration missing: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN required")
  }

  redisInstance = new Redis({
    url,
    token,
    automaticDeserialization: true,
    retry: {
      retries: 3,
      backoff: (retryCount) => Math.min(1000 * Math.pow(2, retryCount), 10000),
    },
  })

  return redisInstance
}

export const redis = new Proxy({} as Redis, {
  get(_, prop) {
    const instance = getRedis()
    const value = (instance as unknown as Record<string, unknown>)[prop as string]
    if (typeof value === "function") {
      return value.bind(instance)
    }
    return value
  },
})

const localCache = new Map<string, { value: unknown; expiry: number }>()
const LOCAL_CACHE_MAX_SIZE = 1000
const LOCAL_CACHE_DEFAULT_TTL = 120000

function cleanupLocalCache(): void {
  if (localCache.size <= LOCAL_CACHE_MAX_SIZE) return
  
  const now = Date.now()
  const entries = Array.from(localCache.entries())
  const expired = entries.filter(([, v]) => v.expiry < now)
  expired.forEach(([k]) => localCache.delete(k))
  
  if (localCache.size > LOCAL_CACHE_MAX_SIZE) {
    const sorted = entries.sort((a, b) => a[1].expiry - b[1].expiry)
    const toRemove = sorted.slice(0, localCache.size - LOCAL_CACHE_MAX_SIZE + 100)
    toRemove.forEach(([k]) => localCache.delete(k))
  }
}

export async function getWithCache<T>(
  key: string,
  options?: { localTtl?: number; skipLocal?: boolean }
): Promise<T | null> {
  const { localTtl = LOCAL_CACHE_DEFAULT_TTL, skipLocal = false } = options || {}

  if (!skipLocal) {
    const cached = localCache.get(key)
    if (cached && cached.expiry > Date.now()) {
      return cached.value as T
    }
    localCache.delete(key)
  }

  try {
    const value = await redis.get<T>(key)
    redisHealthy = true
    
    if (value !== null && !skipLocal) {
      localCache.set(key, { value, expiry: Date.now() + localTtl })
      cleanupLocalCache()
    }

    return value
  } catch (error) {
    redisHealthy = false
    logger.warn({ err: error, key }, "Redis get failed, using local cache only")
    return null
  }
}

export async function setWithCache(
  key: string,
  value: unknown,
  options?: { ex?: number; localTtl?: number }
): Promise<void> {
  const { ex, localTtl = LOCAL_CACHE_DEFAULT_TTL } = options || {}
  const stringValue = typeof value === "string" ? value : JSON.stringify(value)

  localCache.set(key, { 
    value, 
    expiry: Date.now() + Math.min(localTtl, (ex || 3600) * 1000) 
  })
  cleanupLocalCache()

  try {
    if (ex) {
      await redis.set(key, stringValue, { ex })
    } else {
      await redis.set(key, stringValue)
    }
    redisHealthy = true
  } catch (error) {
    redisHealthy = false
    logger.warn({ err: error, key }, "Redis set failed, using local cache only")
  }
}

export async function deleteWithCache(key: string): Promise<void> {
  localCache.delete(key)
  try {
    await redis.del(key)
    redisHealthy = true
  } catch (error) {
    redisHealthy = false
    logger.warn({ err: error, key }, "Redis delete failed")
  }
}

/** Faqat lokalkeshni tozalaydi, Redis'dagi kalitni o'chirmaydi (sessiya yangilangach keyingi o'qish yangi qiymatni olishi uchun). */
export function invalidateLocalCacheKey(key: string): void {
  localCache.delete(key)
}

export function invalidateLocalCache(pattern?: string): void {
  if (!pattern) {
    localCache.clear()
    return
  }

  const regex = new RegExp(pattern.replace(/\*/g, ".*"))
  for (const key of localCache.keys()) {
    if (regex.test(key)) {
      localCache.delete(key)
    }
  }
}

/** TTL sekundda; uzoq saqlash uchun lib/server/cache.ts dagi CACHE_DEFAULT_TTL_SECONDS dan foydalanish mumkin */
export const setRedisValue = async (key: string, value: unknown, ttlSeconds?: number) => {
  await setWithCache(key, value, ttlSeconds ? { ex: ttlSeconds } : undefined)
}

export const getRedisValue = async <T>(key: string): Promise<T | null> => {
  return getWithCache<T>(key)
}

export const deleteRedisValue = async (key: string) => {
  await deleteWithCache(key)
}

export async function mget<T>(...keys: string[]): Promise<(T | null)[]> {
  if (keys.length === 0) return []
  
  const now = Date.now()
  const results: (T | null)[] = new Array(keys.length).fill(null)
  const missingKeys: { index: number; key: string }[] = []

  for (let i = 0; i < keys.length; i++) {
    const cached = localCache.get(keys[i])
    if (cached && cached.expiry > now) {
      results[i] = cached.value as T
    } else {
      missingKeys.push({ index: i, key: keys[i] })
    }
  }

  if (missingKeys.length > 0) {
    const fetchedKeys = missingKeys.map((m) => m.key)
    const fetched = await redis.mget<T[]>(...fetchedKeys)
    
    for (let i = 0; i < missingKeys.length; i++) {
      const { index, key } = missingKeys[i]
      const value = fetched[i]
      results[index] = value
      
      if (value !== null) {
        localCache.set(key, { value, expiry: now + LOCAL_CACHE_DEFAULT_TTL })
      }
    }
  }

  cleanupLocalCache()
  return results
}

export async function mset(
  entries: Array<{ key: string; value: unknown; ex?: number }>
): Promise<void> {
  if (entries.length === 0) return

  const pipeline = redis.pipeline()
  const now = Date.now()

  for (const { key, value, ex } of entries) {
    const stringValue = typeof value === "string" ? value : JSON.stringify(value)
    if (ex) {
      pipeline.set(key, stringValue, { ex })
    } else {
      pipeline.set(key, stringValue)
    }
    localCache.set(key, {
      value,
      expiry: now + Math.min(LOCAL_CACHE_DEFAULT_TTL, (ex || 3600) * 1000),
    })
  }

  await pipeline.exec()
  cleanupLocalCache()
}

export async function healthCheck(): Promise<boolean> {
  try {
    const result = await redis.ping()
    return result === "PONG"
  } catch {
    return false
  }
}

export function getLocalCacheStats(): { size: number; maxSize: number; redisHealthy: boolean } {
  return {
    size: localCache.size,
    maxSize: LOCAL_CACHE_MAX_SIZE,
    redisHealthy,
  }
}

export function isRedisHealthy(): boolean {
  return redisHealthy
}
