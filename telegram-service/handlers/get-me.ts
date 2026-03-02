import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients, healthCheckIntervals } from '../state'
import { GetMeData } from '../utils/types'
import { handleSessionTerminated } from '../utils/session-handler'
import { prisma } from '../config'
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
    
    // Handle AUTH_KEY_DUPLICATED error - session is being used elsewhere
    if (errMsg.includes('AUTH_KEY_DUPLICATED') || errMsg.includes('AUTH_KEY_UNREGISTERED') || errMsg.includes('SESSION_REVOKED')) {
      logger.warn(`[getMe] Session muammosi aniqlandi, session o'chirilmoqda: ${channelAccountId}`)
      
      // Get workspaceId from database
      const channelAccount = await prisma.channelAccount.findUnique({
        where: { id: channelAccountId },
        select: { workspaceId: true },
      }).catch(() => null)
      
      if (channelAccount) {
        // Notify system about terminated session
        await handleSessionTerminated({
          channelAccountId,
          workspaceId: channelAccount.workspaceId,
          reason: 'auth_key_duplicated',
          publisher,
        })
      }
    }
    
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
