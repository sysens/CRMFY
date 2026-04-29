import bigInt from 'big-integer'
import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { activeClients } from '../state'
import { withTelegramPrefix } from '../utils/redis'
import { DownloadMediaData } from '../utils/types'
import { isAuthError, toSafeError } from '../utils/error-handler'
import { trackMediaDownload } from '../utils/metrics'
import type { Redis } from 'ioredis'

const MEDIA_URL_CACHE_TTL_SEC = 30 * 24 * 3600

function buildMediaUrlCacheKey(channelAccountId: string, fileId: string): string {
  return withTelegramPrefix(`telegram:media-url:${channelAccountId}:${fileId}`)
}

export async function handleDownloadMedia(publisher: Redis | null, data: DownloadMediaData) {
  const { channelAccountId, fileId, requestId, workspaceId } = data
  if (!workspaceId || !/^[a-zA-Z0-9_-]{1,64}$/.test(workspaceId)) {
    const error = new Error('Invalid workspaceId')
    const safeError = toSafeError(error)
    if (publisher) {
      const payload = JSON.stringify({
        success: false,
        error: safeError.message,
        code: safeError.code,
      })
      await publisher.setex(withTelegramPrefix(`telegram:media-response:${requestId}`), 120, payload)
      await publisher.publish(withTelegramPrefix(`telegram:media-response:${requestId}`), payload)
    }
    return
  }

  if (publisher) {
    const cachedUrl = await publisher.get(buildMediaUrlCacheKey(channelAccountId, fileId))
    if (typeof cachedUrl === 'string' && cachedUrl.length > 0) {
      const payload = JSON.stringify({
        success: true,
        url: cachedUrl,
      })
      await publisher.setex(withTelegramPrefix(`telegram:media-response:${requestId}`), 120, payload)
      await publisher.publish(withTelegramPrefix(`telegram:media-response:${requestId}`), payload)
      logger.info(`Media cache hit for ${fileId}`)
      return
    }
  }

  const MAX_RETRIES = 3
  let lastError: Error | null = null

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const client = activeClients.get(channelAccountId)
      if (!client) {
        throw new Error(`Client not found: ${channelAccountId}`)
      }

      if (!client.connected) {
        logger.warn(`Client ${channelAccountId} not connected, attempting reconnect...`)
        await client.connect()
      }

      let buffer: Buffer
      let fileName: string
      let mimeType: string

      const isPhoto = fileId.startsWith('photo_')
      const cleanFileId = isPhoto ? fileId.replace('photo_', '') : fileId
      const parts = cleanFileId.split('_')

      if (parts.length < 3) {
        throw new Error(`Invalid fileId format: ${fileId}`)
      }

      const [idStr, accessHashStr, fileRefBase64] = parts

      let id: bigInt.BigInteger
      let accessHash: bigInt.BigInteger
      let fileReference: Buffer

      try {
        id = bigInt(idStr)
        accessHash = bigInt(accessHashStr)
        fileReference = Buffer.from(fileRefBase64, 'base64')

        if (!id || !accessHash || fileReference.length === 0) {
          throw new Error('Invalid BigInt conversion or empty file reference')
        }
      } catch (error) {
        throw new Error(`Invalid fileId format: ${fileId} - ${error instanceof Error ? error.message : 'Unknown error'}`)
      }

      const MAX_FILE_SIZE = 100 * 1024 * 1024

      if (isPhoto) {
        buffer = (await client.downloadFile(
          new Api.InputPhotoFileLocation({
            id,
            accessHash,
            fileReference,
            thumbSize: 'y',
          }),
          { dcId: undefined }
        )) as Buffer

        if (buffer.length > MAX_FILE_SIZE) {
          throw new Error(`Photo file too large: ${buffer.length} bytes`)
        }

        fileName = `photo_${idStr}.jpg`
        mimeType = 'image/jpeg'
      } else {
        buffer = (await client.downloadFile(
          new Api.InputDocumentFileLocation({
            id,
            accessHash,
            fileReference,
            thumbSize: '',
          }),
          { dcId: undefined }
        )) as Buffer

        if (buffer.length > MAX_FILE_SIZE) {
          throw new Error(`Document file too large: ${buffer.length} bytes`)
        }

        fileName = `document_${idStr}`
        mimeType = 'application/octet-stream'
      }

      // ✅ Upload to R2 instead of storing in Redis
      const { uploadToR2 } = await import('../utils/r2-storage')
      const r2Key = `${workspaceId}/telegram/${fileName}`
      const url = await uploadToR2(r2Key, buffer, mimeType)

      const responseData = {
        success: true,
        url, // ✅ Return URL instead of base64 buffer
        fileName,
        mimeType,
        fileSize: buffer.length,
      }

      if (publisher) {
        await publisher.setex(
          buildMediaUrlCacheKey(channelAccountId, fileId),
          MEDIA_URL_CACHE_TTL_SEC,
          url
        )

        // ✅ Store in Redis for fallback
        await publisher.setex(
          withTelegramPrefix(`telegram:media-response:${requestId}`),
          120,
          JSON.stringify(responseData)
        )
        
        // ✅ Publish to Pub/Sub channel for event-driven waiting
        await publisher.publish(
          withTelegramPrefix(`telegram:media-response:${requestId}`),
          JSON.stringify(responseData)
        )
      }

      // ✅ Track success metrics
      trackMediaDownload(true, buffer.length)

      logger.info(`Media downloaded and uploaded to R2: ${fileId} (${fileName}, ${buffer.length} bytes)`)
      return
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error')
      const errorMessage = lastError.message

      if (errorMessage.includes('FILE_REFERENCE') || errorMessage.includes('FILE_REFERENCE_EXPIRED')) {
        logger.warn('Telegram media file reference expired; download will not be retried', {
          channelAccountId,
          requestId,
        })
        break
      }

      if (isAuthError(lastError)) {
        logger.warn(`Auth error for ${fileId}, cannot retry`)
        break
      }

      if (attempt < MAX_RETRIES) {
        const delay = attempt * 1000
        logger.warn(`Download attempt ${attempt} failed for ${fileId}, retrying in ${delay}ms...`)
        await new Promise((resolve) => setTimeout(resolve, delay))
      } else {
        logger.error(`Failed to download media ${fileId} after ${MAX_RETRIES} attempts:`, errorMessage)
      }
    }
  }

  // ✅ Safe error message
  const safeError = toSafeError(lastError, { log: false })
  
  // ✅ Track failure metrics
  trackMediaDownload(false)
  
  if (publisher) {
    const payload = JSON.stringify({
      success: false,
      error: safeError.message,
      code: safeError.code,
    })
    await publisher.setex(withTelegramPrefix(`telegram:media-response:${requestId}`), 120, payload)
    await publisher.publish(withTelegramPrefix(`telegram:media-response:${requestId}`), payload)
  }
}
