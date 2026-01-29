import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { activeClients } from '../state'
import { withTelegramPrefix, telegramChannels } from '../utils/redis'
import { DownloadProfilePhotoData } from '../utils/types'
import { isAuthError, toSafeError } from '../utils/error-handler'
import type { Redis } from 'ioredis'

/**
 * Download Profile Photo Handler
 * 
 * Telegram foydalanuvchisining profil rasmini yuklab oladi va R2'ga saqlaydi
 */
export async function handleDownloadProfilePhoto(publisher: Redis | null, data: DownloadProfilePhotoData) {
  const { channelAccountId, userId, requestId, workspaceId } = data

  if (!workspaceId || !/^[a-zA-Z0-9_-]{1,64}$/.test(workspaceId)) {
    const error = new Error('Invalid workspaceId')
    const safeError = toSafeError(error)
    if (publisher) {
      const payload = JSON.stringify({
        success: false,
        error: safeError.message,
        code: safeError.code,
      })
      await publisher.setex(telegramChannels.profilePhotoResponse(requestId), 120, payload)
    }
    return
  }

  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected, attempting reconnect...`)
      await client.connect()
    }

    // GramJS downloadProfilePhoto methodi
    const buffer = await client.downloadProfilePhoto(userId) as Buffer

    if (!buffer || buffer.length === 0) {
      // Profil rasmi yo'q
      const responseData = {
        success: true,
        url: null,
        message: 'No profile photo',
      }
      if (publisher) {
        await publisher.setex(
          telegramChannels.profilePhotoResponse(requestId),
          120,
          JSON.stringify(responseData)
        )
      }
      logger.info(`No profile photo for user ${userId}`)
      return
    }

    // R2'ga yuklash
    const { uploadToR2 } = await import('../utils/r2-storage')
    const fileName = `profile_${userId}_${Date.now()}.jpg`
    const r2Key = `${workspaceId}/telegram/avatars/${fileName}`
    const url = await uploadToR2(r2Key, buffer, 'image/jpeg')

    const responseData = {
      success: true,
      url,
      fileName,
      fileSize: buffer.length,
    }

    if (publisher) {
      await publisher.setex(
        telegramChannels.profilePhotoResponse(requestId),
        120,
        JSON.stringify(responseData)
      )
    }

    logger.info(`Profile photo downloaded for user ${userId}: ${url}`)
  } catch (error) {
    const safeError = toSafeError(error instanceof Error ? error : new Error('Unknown error'))
    
    logger.error(`Failed to download profile photo for ${userId}:`, safeError.message)

    if (publisher) {
      const payload = JSON.stringify({
        success: false,
        error: safeError.message,
        code: safeError.code,
      })
      await publisher.setex(telegramChannels.profilePhotoResponse(requestId), 120, payload)
    }
  }
}
