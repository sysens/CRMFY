import { logger } from "./logger"
import { redis } from "./redis"

interface CacheEntry<T> {
  data: T
  timestamp: number
  hits: number
}

/**
 * Multi-level cache: L1 (Memory) → L2 (Redis)
 */
export class MultiLevelCache<T> {
  private l1Cache = new Map<string, CacheEntry<T>>()
  private readonly l1MaxSize: number
  private readonly l1TTL: number
  private readonly l2TTL: number
  
  // ✅ Metrics
  private l1Hits = 0
  private l2Hits = 0
  private misses = 0
  
  constructor(
    private readonly prefix: string,
    options: {
      l1MaxSize?: number
      l1TTL?: number
      l2TTL?: number
    } = {}
  ) {
    this.l1MaxSize = options.l1MaxSize ?? 1000
    this.l1TTL = options.l1TTL ?? 60000 // 1 minute
    this.l2TTL = options.l2TTL ?? 1800 // 30 minutes
    
    // Periodic L1 cleanup
    setInterval(() => this.cleanupL1(), 30000)
  }
  
  async get(key: string): Promise<T | null> {
    const fullKey = `${this.prefix}:${key}`
    
    // L1: Memory cache
    const l1Entry = this.l1Cache.get(fullKey)
    if (l1Entry) {
      const age = Date.now() - l1Entry.timestamp
      if (age < this.l1TTL) {
        l1Entry.hits++
        this.l1Hits++
        logger.debug({ key: fullKey, level: 'L1' }, 'Cache hit')
        return l1Entry.data
      } else {
        this.l1Cache.delete(fullKey)
      }
    }
    
    // L2: Redis cache
    try {
      const l2Data = await redis.get(fullKey)
      if (l2Data && typeof l2Data === 'string') {
        const data = JSON.parse(l2Data) as T
        
        // Promote to L1
        this.setL1(fullKey, data)
        
        this.l2Hits++
        logger.debug({ key: fullKey, level: 'L2' }, 'Cache hit')
        return data
      }
    } catch (error) {
      logger.warn({ err: error, key: fullKey }, 'L2 cache error')
    }
    
    this.misses++
    logger.debug({ key: fullKey }, 'Cache miss')
    return null
  }
  
  async set(key: string, value: T): Promise<void> {
    const fullKey = `${this.prefix}:${key}`
    
    // Set L1
    this.setL1(fullKey, value)
    
    // Set L2
    try {
      await redis.setex(fullKey, this.l2TTL, JSON.stringify(value))
    } catch (error) {
      logger.warn({ err: error, key: fullKey }, 'L2 cache set error')
    }
  }
  
  async delete(key: string): Promise<void> {
    const fullKey = `${this.prefix}:${key}`
    
    // Delete from L1
    this.l1Cache.delete(fullKey)
    
    // Delete from L2
    try {
      await redis.del(fullKey)
    } catch (error) {
      logger.warn({ err: error, key: fullKey }, 'L2 cache delete error')
    }
  }
  
  private setL1(key: string, data: T) {
    // LRU eviction if cache is full
    if (this.l1Cache.size >= this.l1MaxSize) {
      this.evictLRU()
    }
    
    this.l1Cache.set(key, {
      data,
      timestamp: Date.now(),
      hits: 0
    })
  }
  
  private evictLRU() {
    let lruKey: string | null = null
    let lruHits = Infinity
    let lruTimestamp = Infinity
    
    for (const [key, entry] of this.l1Cache.entries()) {
      // Evict least recently used (lowest hits, oldest timestamp)
      if (entry.hits < lruHits || (entry.hits === lruHits && entry.timestamp < lruTimestamp)) {
        lruKey = key
        lruHits = entry.hits
        lruTimestamp = entry.timestamp
      }
    }
    
    if (lruKey) {
      this.l1Cache.delete(lruKey)
      logger.debug({ key: lruKey }, 'L1 cache evicted (LRU)')
    }
  }
  
  private cleanupL1() {
    const now = Date.now()
    let cleaned = 0
    
    for (const [key, entry] of this.l1Cache.entries()) {
      if (now - entry.timestamp > this.l1TTL) {
        this.l1Cache.delete(key)
        cleaned++
      }
    }
    
    if (cleaned > 0) {
      logger.debug({ cleaned, size: this.l1Cache.size }, 'L1 cache cleanup')
    }
  }
  
  getStats() {
    const total = this.l1Hits + this.l2Hits + this.misses
    const hitRate = total > 0 ? ((this.l1Hits + this.l2Hits) / total * 100).toFixed(2) : '0'
    
    return {
      prefix: this.prefix,
      l1Size: this.l1Cache.size,
      l1MaxSize: this.l1MaxSize,
      l1Usage: (this.l1Cache.size / this.l1MaxSize * 100).toFixed(2) + '%',
      l1Hits: this.l1Hits,
      l2Hits: this.l2Hits,
      misses: this.misses,
      total: total,
      hitRate: hitRate + '%'
    }
  }
}

// Global caches
export const userInfoCache = new MultiLevelCache<any>('telegram:user-info', {
  l1MaxSize: 500,
  l1TTL: 60000, // 1 minute
  l2TTL: 1800 // 30 minutes
})

export const chatCache = new MultiLevelCache<any>('telegram:chat', {
  l1MaxSize: 1000,
  l1TTL: 120000, // 2 minutes
  l2TTL: 3600 // 1 hour
})

export const mediaMetadataCache = new MultiLevelCache<any>('telegram:media-metadata', {
  l1MaxSize: 2000,
  l1TTL: 300000, // 5 minutes
  l2TTL: 7200 // 2 hours
})

