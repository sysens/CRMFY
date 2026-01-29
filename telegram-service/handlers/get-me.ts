import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients } from '../state'
import { GetMeData } from '../utils/types'
import type { Redis } from 'ioredis'

export async function handleGetMe(publisher: Redis | null, data: GetMeData) {
  const { channelAccountId, requestId } = data

  logger.info(`[getMe] So'rov qabul qilindi – channelAccountId=${channelAccountId} requestId=${requestId} userInfoChannel=${telegramChannels.userInfo}`)

  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      logger.warn(`[getMe] Client topilmadi – channelAccountId=${channelAccountId} requestId=${requestId} (activeClients da yo'q, telegram-service qayta ishga tushirilgan bo'lishi mumkin)`)
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    const me = (await client.getMe()) as Api.User
    logger.info(`[getMe] client.getMe() muvaffaqiyatli – channelAccountId=${channelAccountId} username=${me.username ?? ''}`)

    await safeRedisPublish(
      publisher,
      telegramChannels.userInfo,
      JSON.stringify({
        requestId,
        success: true,
        user: {
          id: me.id.toString(),
          firstName: me.firstName,
          lastName: me.lastName,
          username: me.username,
          phone: me.phone,
        },
      })
    )
    logger.info(`[getMe] Javob Redis ga yuborildi – channel=${telegramChannels.userInfo}`)
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`[getMe] Xato – javob success=false bilan yuboriladi channelAccountId=${channelAccountId} error=${errMsg}`)
    await safeRedisPublish(
      publisher,
      telegramChannels.userInfo,
      JSON.stringify({
        requestId,
        success: false,
        error: errMsg,
      })
    )
  }
}
