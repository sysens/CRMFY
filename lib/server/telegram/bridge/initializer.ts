/**
 * Telegram Bridge Initializer
 * 
 * Telegram bridge'ni ishga tushirish
 */

import { logger } from '../../logger'
import { ensureSubscriber, subscribeToChannels } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { startMessageSubscriber } from './subscriber'
import { sessionManager } from '../../telegram-session-manager'
import { cacheWarmer } from '../../telegram-cache-warmer'

/**
 * Start Telegram Bridge
 * 
 * Barcha Telegram bridge komponentlarini ishga tushiradi:
 * - Redis subscriber
 * - Message subscriber
 * - Session manager
 * - Cache warmer
 */
export async function startTelegramBridge(): Promise<void> {
  try {
    // Initialize Redis subscriber
    const subscriber = await ensureSubscriber()

    if (subscriber) {
      // Subscribe to response channels
      await subscribeToChannels([
        telegramChannels.authResponse,
        telegramChannels.sent,
        telegramChannels.userInfo,
        telegramChannels.activateResponse,
      ])

      // Start message subscriber
      await startMessageSubscriber()

      // Start session manager
      sessionManager.start()

      // Start cache warmer
      await cacheWarmer.start()

      logger.info('Telegram bridge initialized with session manager and cache warmer')
    } else {
      logger.warn('Telegram bridge not initialized: Redis not configured')
    }
  } catch (error) {
    logger.warn({ err: error }, 'Telegram bridge initialization failed (Redis unavailable)')
  }
}
