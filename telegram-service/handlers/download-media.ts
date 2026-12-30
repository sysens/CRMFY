import bigInt from 'big-integer'
import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { activeClients } from '../state'
import { withTelegramPrefix } from '../utils/redis'
import { DownloadMediaData } from '../utils/types'
import { isAuthError, toSafeError } from '../utils/error-handler'
import { trackMediaDownload } from '../utils/metrics'
import { toByteCount } from '../utils/utils'
import { connectClient } from '../utils/client-connection'
import { describeIncomingDocument } from '../utils/attachment'
import type { Redis } from 'ioredis'

const MEDIA_URL_CACHE_TTL_SEC = 30 * 24 * 3600
const MAX_FILE_SIZE = 100 * 1024 * 1024

function fileTooLargeError(sizeBytes: number | string): Error {
  return new Error(`FILE_TOO_LARGE: ${sizeBytes} bytes exceeds the ${MAX_FILE_SIZE} bytes limit`)
}

/**
 * Aborts a GramJS download as soon as more than MAX_FILE_SIZE bytes arrived, so an oversized
 * file is never buffered completely in memory (the fileId carries no size information).
 */
function abortWhenTooLarge(downloaded: bigInt.BigInteger): void {
  if (downloaded.greater(MAX_FILE_SIZE)) {
    throw fileTooLargeError(`>${downloaded.toString()}`)
  }
}

function buildMediaUrlCacheKey(channelAccountId: string, fileId: string): string {
  return withTelegramPrefix(`telegram:media-url:${channelAccountId}:${fileId}`)
}

export async function handleDownloadMedia(publisher: Redis | null, data: DownloadMediaData) {
  const { channelAccountId, fileId, requestId, workspaceId } = data
  const declaredFileSize = toByteCount(data.fileSize)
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

  // Provider size known up-front (document.size / largest photo size) – reject before downloading.
  if (declaredFileSize !== undefined && declaredFileSize > MAX_FILE_SIZE) {
    const safeError = toSafeError(fileTooLargeError(declaredFileSize))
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
        await connectClient(client)
      }

      let buffer: Buffer
      let fileName: string
      let mimeType: string
      let contentDisposition: string | undefined

      const isPhoto = fileId.startsWith('photo_')
      const cleanFileId = isPhoto ? fileId.replace('photo_', '') : fileId
      const parts = cleanFileId.split('_')

      if (parts.length < 3) {
        throw new Error(`Invalid fileId format: ${fileId}`)
      }

      // Photos saved before the size was part of the id are asked for in the usual one.
      const [idStr, accessHashStr, fileRefBase64, photoSizeType = 'y'] = parts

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

      if (isPhoto) {
        buffer = (await client.downloadFile(
          new Api.InputPhotoFileLocation({
            id,
            accessHash,
            fileReference,
            thumbSize: photoSizeType,
          }),
          { dcId: undefined, progressCallback: abortWhenTooLarge }
        )) as Buffer

        if (buffer.length > MAX_FILE_SIZE) {
          throw fileTooLargeError(buffer.length)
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
          { dcId: undefined, progressCallback: abortWhenTooLarge }
        )) as Buffer

        if (buffer.length > MAX_FILE_SIZE) {
          throw fileTooLargeError(buffer.length)
        }

        ;({ fileName, mimeType, contentDisposition } = describeIncomingDocument(
          id.toString(),
          data.fileName,
          data.mediaType
        ))
      }

      // ✅ Upload to R2 instead of storing in Redis
      const { uploadToR2 } = await import('../utils/r2-storage')
      const r2Key = `${workspaceId}/telegram/${fileName}`
      const url = await uploadToR2(r2Key, buffer, mimeType, contentDisposition)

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

      if (errorMessage.includes('FILE_TOO_LARGE')) {
        logger.warn(`Telegram media ${fileId} exceeds ${MAX_FILE_SIZE} bytes; download aborted`)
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
