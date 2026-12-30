import { Api } from 'telegram'
import type { TelegramClient } from 'telegram'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients } from '../state'
import { GetMeData } from '../utils/types'
import { terminateSessionOnAuthError } from '../utils/session-handler'
import type { Redis } from 'ioredis'

const CLIENT_LOOKUP_RETRY_DELAYS_MS = [100, 150, 250, 500, 1000]

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function waitForActiveClient(channelAccountId: string): Promise<TelegramClient | null> {
  const existingClient = activeClients.get(channelAccountId)
  if (existingClient) return existingClient

  for (const delayMs of CLIENT_LOOKUP_RETRY_DELAYS_MS) {
    await sleep(delayMs)
    const retriedClient = activeClients.get(channelAccountId)
    if (retriedClient) return retriedClient
  }

  return null
}

export async function handleGetMe(publisher: Redis | null, data: GetMeData) {
  const { channelAccountId, requestId } = data

  logger.info(`[getMe] So'rov qabul qilindi – channelAccountId=${channelAccountId} requestId=${requestId} userInfoChannel=${telegramChannels.userInfo}`)

  try {
    const client = await waitForActiveClient(channelAccountId)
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
    const logMessage = `[getMe] Xato – javob success=false bilan yuboriladi channelAccountId=${channelAccountId} error=${errMsg}`
    if (errMsg.includes('Client not found')) {
      logger.warn(logMessage)
    } else {
      logger.error(logMessage)
    }
    
    // The CRM health check asks through here too, so this also announces what it finds.
    await terminateSessionOnAuthError(channelAccountId, error, publisher)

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
