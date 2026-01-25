import bigInt from 'big-integer'
import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { activeClients } from '../state'
import { withTelegramPrefix } from '../utils/redis'
import { DownloadMediaData } from '../utils/types'
import type { Redis } from 'ioredis'

export async function handleDownloadMedia(publisher: Redis | null, data: DownloadMediaData) {
  const { channelAccountId, fileId, requestId } = data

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

      if (publisher) {
        await publisher.setex(
          withTelegramPrefix(`telegram:media-response:${requestId}`),
          120,
          JSON.stringify({
            success: true,
            buffer: Buffer.from(buffer).toString('base64'),
            fileName,
            mimeType,
          })
        )
      }


      logger.info(`Media downloaded: ${fileId} (${fileName}, ${buffer.length} bytes)`)
      return
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error')
      const errorMessage = lastError.message

      if (errorMessage.includes('FILE_REFERENCE') || errorMessage.includes('FILE_REFERENCE_EXPIRED')) {
        logger.warn(`File reference expired for ${fileId}, cannot retry`)
        break
      }

      if (errorMessage.includes('AUTH_KEY') || errorMessage.includes('SESSION_') || errorMessage.includes('401')) {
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

  const errorMessage = lastError?.message || 'Unknown error'
  if (publisher) {
    await publisher.setex(
      withTelegramPrefix(`telegram:media-response:${requestId}`),
      120,
      JSON.stringify({
        success: false,
        error: errorMessage,
      })
    )
  }

}
