import { logger } from "./logger"
import { chatCache } from "./multi-level-cache"
import { redis } from "./redis"
import { createResponseWait, isSubscriberConnected } from "./telegram/redis/subscriber"
import { TelegramTimeoutError } from "./telegram/errors/telegram-errors"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const FAIL_OPEN = process.env.TELEGRAM_CHAT_VALIDATION_FAIL_OPEN !== "false" // Default true

interface ChatValidationResult {
  valid: boolean
  entity?: any
  error?: string
}

/**
 * Chat ID Validator with caching
 * Prevents sending messages to invalid chats
 */
export class ChatValidator {
  private validationCache = new Map<string, ChatValidationResult>()
  private readonly CACHE_TTL = 3600000 // 1 hour

  /**
   * Validate chat ID before sending message
   */
  async validateChatId(
    channelAccountId: string,
    chatId: string
  ): Promise<ChatValidationResult> {
    const cacheKey = `${channelAccountId}:${chatId}`

    // Check memory cache
    const cached = this.validationCache.get(cacheKey)
    if (cached) {
      logger.debug({ chatId, cached: true }, 'Chat validation cache hit')
      return cached
    }

    // Check multi-level cache
    const cachedEntity = await chatCache.get(cacheKey)
    if (cachedEntity) {
      const result: ChatValidationResult = { valid: true, entity: cachedEntity }
      this.validationCache.set(cacheKey, result)
      logger.debug({ chatId, cached: true, level: 'L2' }, 'Chat validation cache hit')
      return result
    }

    // Validate via service
    try {
      const result = await this.validateViaService(channelAccountId, chatId)

      // Cache result
      this.validationCache.set(cacheKey, result)
      if (result.valid && result.entity) {
        await chatCache.set(cacheKey, result.entity)
      }

      logger.debug({ chatId, valid: result.valid }, 'Chat validated')
      return result
    } catch (error) {
      logger.error({ err: error, chatId }, 'Chat validation failed')
      return {
        valid: false,
        error: error instanceof Error ? error.message : 'Validation failed'
      }
    }
  }
  
  private async validateViaService(
    channelAccountId: string,
    chatId: string
  ): Promise<ChatValidationResult> {
    // Check if subscriber is available (telegram-service may not support validate-chat)
    if (!isSubscriberConnected()) {
      logger.debug({ chatId }, 'Subscriber not connected, skipping validation (fail-open)')
      return FAIL_OPEN ? { valid: true } : { valid: false, error: 'Subscriber unavailable' }
    }

    // Request validation from telegram-service
    const requestId = `validate-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const responseChannel = withTelegramPrefix(`telegram:validate-response:${requestId}`)

    try {
      const responseWait = await createResponseWait(
        responseChannel,
        (data) => (data as { requestId?: string }).requestId === requestId,
        3000
      )

      try {
        await redis.publish(
          withTelegramPrefix('telegram:validate-chat'),
          JSON.stringify({
            channelAccountId,
            chatId,
            requestId
          })
        )
      } catch (error) {
        await responseWait.cancel()
        throw error
      }

      // Wait for response via pub/sub (polling emas!)
      const responseResult = await responseWait.result
      if (!responseResult.ok) {
        throw responseResult.error
      }
      const response = responseResult.response

      // TelegramResponse format: { success?, error?, requestId?, ... }
      if (response.success === false) {
        return FAIL_OPEN
          ? { valid: true }
          : { valid: false, error: response.error || 'Validation failed' }
      }

      // Response muvaffaqiyatli bo'lsa valid deb qabul qilamiz
      return { valid: true }
    } catch (error) {
      // Timeout yoki boshqa xato - telegram-service validate-chat ni qo'llab-quvvatlamasligi mumkin
      if (error instanceof TelegramTimeoutError) {
        logger.debug({ chatId, error: error.message }, 'Validation timeout (telegram-service may not support validate-chat)')
      } else {
        logger.warn({ err: error, chatId }, 'Service validation failed')
      }
      // Fail-open: telegram-service javob bermasa ham xabar yuborishga ruxsat beramiz
      return FAIL_OPEN ? { valid: true } : { valid: false, error: 'Validation unavailable' }
    }
  }

  /**
   * Pre-validate multiple chat IDs
   */
  async validateBatch(
    channelAccountId: string,
    chatIds: string[]
  ): Promise<Map<string, boolean>> {
    const results = new Map<string, boolean>()

    await Promise.all(
      chatIds.map(async (chatId) => {
        const result = await this.validateChatId(channelAccountId, chatId)
        results.set(chatId, result.valid)
      })
    )

    return results
  }

  /**
   * Invalidate cache for a chat
   */
  invalidate(channelAccountId: string, chatId: string) {
    const cacheKey = `${channelAccountId}:${chatId}`
    this.validationCache.delete(cacheKey)
    chatCache.delete(cacheKey)
    logger.debug({ chatId }, 'Chat validation cache invalidated')
  }

  /**
   * Clear all validation cache
   */
  clearCache() {
    this.validationCache.clear()
    logger.info('Chat validation cache cleared')
  }

  getMetrics() {
    return {
      cache_size: this.validationCache.size,
      cache_entries: Array.from(this.validationCache.entries()).map(([key, value]) => ({
        key,
        valid: value.valid
      }))
    }
  }
}

// Global chat validator
export const chatValidator = new ChatValidator()
