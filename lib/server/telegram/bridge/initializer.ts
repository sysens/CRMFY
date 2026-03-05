/**
 * Telegram Bridge Initializer
 * 
 * Telegram bridge'ni ishga tushirish
 */

import { logger } from '../../logger'
import { ensureSubscriber, subscribeToChannels, closeSubscriber } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { startMessageSubscriber } from './subscriber'
import { sessionManager } from '../../telegram-session-manager'
import { cacheWarmer } from '../../telegram-cache-warmer'
import { stopMessageSubscriber } from './subscriber'

/**
 * Start Telegram Bridge
 * 
 * Barcha Telegram bridge komponentlarini ishga tushiradi:
 * - Redis subscriber
 * - Message subscriber
 * - Session manager
 * - Cache warmer
 */
export async function startTelegramBridge(): Promise<boolean> {
  if ((globalThis as { __telegramBridgeStarted?: boolean }).__telegramBridgeStarted) {
    logger.debug('Telegram bridge already started')
    return true
  }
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
      ;(globalThis as { __telegramBridgeStarted?: boolean }).__telegramBridgeStarted = true
      return true
    } else {
      logger.warn('Telegram bridge not initialized: Redis subscriber unavailable')
    }
  } catch (error) {
    logger.warn({ err: error }, 'Telegram bridge initialization failed (Redis unavailable)')
  }

  return false
}

export async function stopTelegramBridge(): Promise<void> {
  if (!(globalThis as { __telegramBridgeStarted?: boolean }).__telegramBridgeStarted) {
    return
  }

  await stopMessageSubscriber().catch(() => {})
  await closeSubscriber().catch(() => {})
  sessionManager.stop()
  cacheWarmer.stop()
  ;(globalThis as { __telegramBridgeStarted?: boolean }).__telegramBridgeStarted = false
  logger.info('Telegram bridge stopped')
}
