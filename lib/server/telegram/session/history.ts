/**
 * Telegram History Sync
 * 
 * Chat history'ni sinxronlash
 */

import { logger } from '../../logger'
import { getReadyPublisher } from '../redis/publisher'
import { telegramChannels } from '../config/channels'

/**
 * Sync Telegram History
 * 
 * Chat history'ni mikroservisdagi sinxronlash so'rovini yuboradi
 * 
 * @param channelAccountId - Channel account ID
 * @param workspaceId - Workspace ID
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 */
export async function syncTelegramHistory(
  channelAccountId: string,
  workspaceId: string,
  chatId?: string
): Promise<void> {
  const pub = await getReadyPublisher()

  // Publish history sync request
  await pub.publish(
    telegramChannels.syncHistory,
    JSON.stringify({
      channelAccountId,
      workspaceId,
      chatId,
    })
  )

  logger.info({ channelAccountId, workspaceId, chatId }, '[telegram] History sync requested')
}
