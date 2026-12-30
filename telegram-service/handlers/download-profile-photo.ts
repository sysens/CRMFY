import { logger } from '../utils/logger'
import { activeClients } from '../state'
import { telegramChannels } from '../utils/redis'
import { DownloadProfilePhotoData } from '../utils/types'
import { toSafeError } from '../utils/error-handler'
import { connectClient } from '../utils/client-connection'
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
      await connectClient(client)
    }

    // GramJS InputPeerni dialog/cache'dan oladi. Agar user hech qachon
    // mijoz aloqasida ko'rilmagan bo'lsa, getInputEntity xato beradi.
    // Bunday holatda jim o'tib ketamiz — bu xato emas, oddiy ma'lumot etishmovchiligi.
    let buffer: Buffer | null = null
    try {
      buffer = (await client.downloadProfilePhoto(userId)) as Buffer
    } catch (entityError) {
      const message = entityError instanceof Error ? entityError.message : String(entityError)
      if (/input entity|peer id invalid|user_id_invalid/i.test(message)) {
        logger.info(`Profile photo skipped (entity unavailable) for user ${userId}`)
        const responseData = { success: true, url: null, message: 'Entity unavailable' }
        if (publisher) {
          await publisher.setex(
            telegramChannels.profilePhotoResponse(requestId),
            120,
            JSON.stringify(responseData)
          )
        }
        return
      }
      throw entityError
    }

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
