/**
 * Telegram Client Disconnect
 * 
 * Client'ni uzish
 */

import { randomUUID } from 'node:crypto'

import { logger } from '../../logger'
import { getReadyPublisher } from '../redis/publisher'
import { createResponseWait } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramAuthError, TelegramConnectionError } from '../errors/telegram-errors'

/**
 * Disconnect Telegram Client
 *
 * Client'ni mikroservis orqali uzadi va javobini kutadi: logout uchun servis bazadagi sessiyani
 * o'qishi mumkin, shuning uchun sessiya faqat shundan keyin tozalanadi
 *
 * @param channelAccountId - Channel account ID
 * @param logOut - Telegram'dan logout qilish yoki yo'q
 * @throws {TelegramConnectionError} Redis configured bo'lmasa yoki servis ishlamayotgan bo'lsa
 * @throws {TelegramTimeoutError} Servis javob bermasa
 * @throws {TelegramAuthError} Telegram'dan logout qilib bo'lmasa
 */
export async function disconnectTelegramClient(
  channelAccountId: string,
  logOut: boolean = false
): Promise<void> {
  const pub = await getReadyPublisher()

  const requestId = randomUUID()
  const responseWait = await createResponseWait(
    telegramChannels.disconnectResponse,
    (data) => data.requestId === requestId,
    TIMEOUT.DEFAULT
  )

  try {
    const receivers = await pub.publish(
      telegramChannels.disconnect,
      JSON.stringify({ channelAccountId, requestId, logOut })
    )
    if (receivers === 0) throw new TelegramConnectionError('Telegram service is not running')
  } catch (error) {
    await responseWait.cancel()
    throw error
  }

  const result = await responseWait.result
  if (!result.ok) throw result.error
  if (!result.response.success) {
    throw new TelegramAuthError(result.response.error || 'Failed to disconnect client', { channelAccountId })
  }

  logger.info({ channelAccountId, logOut }, '[telegram] Disconnected')
}
