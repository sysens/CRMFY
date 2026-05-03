import { logger } from "./logger"
import { isDatabasePoolPressureError, prisma, recoverPrismaAfterPoolPressure } from "./db"
import { getMe } from "./telegram"
import { chatCache } from "./multi-level-cache"

interface WarmAccountRow {
  id: string
  workspaceId: string
}

interface WarmConversationRow {
  externalChatId: string
  channelAccountId: string
  lastMessageAt: Date | null
}

interface WarmMediaMessageRow {
  mediaUrl: string | null
  mediaType: string | null
  id: string
}

interface WarmAccountConversationRow {
  externalChatId: string
}

/**
 * Cache Warmer
 * Pre-loads frequently accessed data into cache on startup
 */
export class CacheWarmer {
  private warmupInterval: NodeJS.Timeout | null = null
  private isWarming = false
  private warmupPromise: Promise<void> | null = null
  private backoffUntilMs = 0
  private backoffMs = 0
  
  /**
   * Start cache warming on application startup
   */
  async start() {
    logger.info('Starting cache warmer...')
    
    // Initial warmup
    await this.warmup()
    
    // Periodic warmup every 10 minutes
    this.warmupInterval = setInterval(() => {
      this.warmup()
    }, 600000) // 10 minutes
    
    logger.info('Cache warmer started')
  }
  
  stop() {
    if (this.warmupInterval) {
      clearInterval(this.warmupInterval)
      this.warmupInterval = null
    }
    logger.info('Cache warmer stopped')
  }
  
  /**
   * Warm up cache with frequently accessed data
   */
  async warmup() {
    if (this.isWarming || this.warmupPromise) {
      logger.debug('Cache warmup already in progress, skipping')
      return this.warmupPromise ?? undefined
    }
    if (this.backoffUntilMs > Date.now()) {
      logger.debug({ retryAt: new Date(this.backoffUntilMs).toISOString() }, 'Cache warmup in backoff, skipping')
      return undefined
    }
    
    this.isWarming = true
    const startTime = Date.now()

    this.warmupPromise = (async () => {
      logger.info('Cache warmup started')
      
      // Warm user info cache
      await this.warmUserInfoCache()
      
      // Warm chat cache
      await this.warmChatCache()
      
      // Warm media metadata cache
      await this.warmMediaCache()
      
      const duration = Date.now() - startTime
      this.backoffMs = 0
      logger.info({ duration }, 'Cache warmup completed')
    })().catch(async (error) => {
      if (error instanceof Error && isDatabasePoolPressureError(error)) {
        this.backoffMs = Math.min(this.backoffMs > 0 ? this.backoffMs * 2 : 60_000, 10 * 60 * 1000)
        this.backoffUntilMs = Date.now() + this.backoffMs
        await recoverPrismaAfterPoolPressure("telegram-cache-warmer")
        logger.warn({ err: error, backoffMs: this.backoffMs }, 'Cache warmup skipped after database pool pressure')
        return
      }
      logger.error({ err: error }, 'Cache warmup failed')
    }).finally(() => {
      this.isWarming = false
      this.warmupPromise = null
    })
    return this.warmupPromise
  }
  
  /**
   * Warm user info cache for all active accounts
   */
  private async warmUserInfoCache() {
    try {
      const accounts = (await prisma.channelAccount.findMany({
        where: {
          provider: 'telegram',
          status: 'active'
        },
        select: {
          id: true,
          workspaceId: true
        },
        take: 100 // Limit to prevent overload
      })) as WarmAccountRow[]
      
      logger.debug({ count: accounts.length }, 'Warming user info cache')
      
      let warmed = 0
      await this.runWithConcurrency(accounts, 5, async (account: WarmAccountRow) => {
        try {
          const userInfo = await getMe(account.id)
          if (userInfo) warmed++
        } catch (error) {
          logger.debug({ err: error, accountId: account.id }, 'Failed to warm user info')
        }
      })
      
      logger.info({ warmed, total: accounts.length }, 'User info cache warmed')
    } catch (error) {
      logger.error({ err: error }, 'Failed to warm user info cache')
    }
  }
  
  /**
   * Warm chat cache with recent conversations
   */
  private async warmChatCache() {
    try {
      const conversations = (await prisma.conversation.findMany({
        where: {
          channelAccount: {
            provider: 'telegram',
            status: 'active'
          },
          deletedAt: null
        },
        select: {
          externalChatId: true,
          channelAccountId: true,
          lastMessageAt: true
        },
        orderBy: {
          lastMessageAt: 'desc'
        },
        take: 500 // Top 500 recent conversations
      })) as WarmConversationRow[]
      
      logger.debug({ count: conversations.length }, 'Warming chat cache')
      
      let warmed = 0
      await this.runWithConcurrency(conversations, 10, async (conv: WarmConversationRow) => {
        try {
          const cacheKey = `${conv.channelAccountId}:${conv.externalChatId}`
          await chatCache.set(cacheKey, {
            chatId: conv.externalChatId,
            valid: true,
            lastMessageAt: conv.lastMessageAt
          })
          warmed++
        } catch (error) {
          logger.debug({ err: error, chatId: conv.externalChatId }, 'Failed to warm chat')
        }
      })
      
      logger.info({ warmed, total: conversations.length }, 'Chat cache warmed')
    } catch (error) {
      logger.error({ err: error }, 'Failed to warm chat cache')
    }
  }
  
  /**
   * Warm media metadata cache
   */
  private async warmMediaCache() {
    try {
      const messages = (await prisma.message.findMany({
        where: {
          mediaUrl: {
            startsWith: 'tg://'
          },
          createdAt: {
            gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) // Last 7 days
          }
        },
        select: {
          mediaUrl: true,
          mediaType: true,
          id: true
        },
        take: 1000 // Top 1000 recent media
      })) as WarmMediaMessageRow[]
      
      logger.debug({ count: messages.length }, 'Warming media cache')
      
      let warmed = 0
      await this.runWithConcurrency(messages, 10, async (message: WarmMediaMessageRow) => {
        if (!message.mediaUrl) return
        try {
          // Extract file ID from URL
          const match = message.mediaUrl.match(/^tg:\/\/([^/]+)\/(.+)$/)
          if (match) {
            const [, channelAccountId, fileId] = match
            const cacheKey = `${channelAccountId}:${fileId}`
            
            // Pre-cache metadata (not actual file)
            await chatCache.set(cacheKey, {
              fileId,
              mimeType: message.mediaType,
              messageId: message.id
            })
            warmed++
          }
        } catch (error) {
          logger.debug({ err: error, mediaUrl: message.mediaUrl }, 'Failed to warm media')
        }
      })
      
      logger.info({ warmed, total: messages.length }, 'Media cache warmed')
    } catch (error) {
      logger.error({ err: error }, 'Failed to warm media cache')
    }
  }
  
  /**
   * Warm cache for specific account
   */
  async warmAccount(channelAccountId: string) {
    try {
      logger.debug({ channelAccountId }, 'Warming cache for account')
      
      // Warm user info
      await getMe(channelAccountId)
      
      // Warm recent chats
      const conversations = (await prisma.conversation.findMany({
        where: {
          channelAccountId,
          deletedAt: null
        },
        select: {
          externalChatId: true
        },
        orderBy: {
          lastMessageAt: 'desc'
        },
        take: 50
      })) as WarmAccountConversationRow[]
      
      for (const conv of conversations) {
        const cacheKey = `${channelAccountId}:${conv.externalChatId}`
        await chatCache.set(cacheKey, {
          chatId: conv.externalChatId,
          valid: true
        })
      }
      
      logger.info({ channelAccountId, chats: conversations.length }, 'Account cache warmed')
    } catch (error) {
      logger.error({ err: error, channelAccountId }, 'Failed to warm account cache')
    }
  }
  
  getMetrics() {
    return {
      is_warming: this.isWarming,
      interval_active: !!this.warmupInterval
    }
  }

  private async runWithConcurrency<T>(
    items: T[],
    limit: number,
    fn: (item: T) => Promise<void>
  ) {
    const executing = new Set<Promise<void>>()
    for (const item of items) {
      const p = fn(item)
      executing.add(p)
      const clean = () => executing.delete(p)
      p.then(clean).catch(clean)
      if (executing.size >= limit) {
        await Promise.race(executing)
      }
    }
    await Promise.allSettled(Array.from(executing))
  }
}

// Global cache warmer
export const cacheWarmer = new CacheWarmer()

