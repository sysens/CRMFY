/**
 * Telegram Client Disconnect
 * 
 * Client'ni uzish
 */

import { logger } from '../../logger'
import { getPublisher } from '../redis/publisher'
import { withTelegramPrefix } from '../config/channels'
import { TelegramConnectionError } from '../errors/telegram-errors'

/**
 * Disconnect Telegram Client
 * 
 * Client'ni mikroservisdagi uzish so'rovini yuboradi
 * 
 * @param channelAccountId - Channel account ID
 * @param logOut - Telegram'dan logout qilish yoki yo'q
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 */
export async function disconnectTelegramClient(
  channelAccountId: string,
  logOut: boolean = false
): Promise<void> {
  const pub = getPublisher()
  if (!pub) {
    logger.warn('Redis not configured, skipping disconnect')
    throw new TelegramConnectionError('Redis not configured for disconnect')
  }

  const telegramDisconnectChannel = withTelegramPrefix('telegram:disconnect')

  // Publish disconnect request
  await pub.publish(
    telegramDisconnectChannel,
    JSON.stringify({
      channelAccountId,
      logOut,
    })
  )

  logger.info({ channelAccountId, logOut }, '[telegram] Disconnect requested')
}
