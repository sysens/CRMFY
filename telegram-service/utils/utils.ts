import { Api } from 'telegram'
import { MediaInfo } from './types'
import { isAuthError as isAuthErrorFromHandler } from './error-handler'

export { isAuthErrorFromHandler as isAuthError }

export function normalizeChatId(chatId: string | number): string | number {
  if (typeof chatId === 'string') {
    const parsed = parseInt(chatId, 10)
    if (!isNaN(parsed)) {
      return parsed
    }
    return chatId
  }

  return chatId
}

/**
 * Provider timestamp for an inbound message: Telegram `message.date` is unix seconds.
 * Falls back to the current time only when the provider value is missing/invalid.
 */
export function toTelegramTimestampMs(date: number | null | undefined): number {
  return typeof date === 'number' && Number.isFinite(date) && date > 0 ? date * 1000 : Date.now()
}

export function extractSenderId(message: Api.Message): string | undefined {
  let senderId: string | undefined
  if (message.fromId) {
    if ('userId' in message.fromId) {
      senderId = message.fromId.userId?.toString()
    } else if ('channelId' in message.fromId) {
      senderId = message.fromId.channelId?.toString()
    } else if ('chatId' in message.fromId) {
      senderId = message.fromId.chatId?.toString()
    }
  }

  return senderId
}

/**
 * Byte count from a Telegram size value: GramJS `long` fields are big-integer objects,
 * but numbers / native bigint / numeric strings are accepted too.
 */
export function toByteCount(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined
  }
  if (typeof value === 'bigint') {
    return value >= BigInt(0) ? Number(value) : undefined
  }
  if (typeof value === 'string') {
    return /^\d+$/.test(value.trim()) ? Number(value.trim()) : undefined
  }
  if (value && typeof (value as { toJSNumber?: unknown }).toJSNumber === 'function') {
    const parsed = (value as { toJSNumber(): number }).toJSNumber()
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
  }
  return undefined
}

/** Largest known byte size among a photo's size variants. */
export function getLargestPhotoSize(photo: Api.Photo): number | undefined {
  let largest: number | undefined
  const consider = (size: number | undefined) => {
    if (size === undefined) return
    if (largest === undefined || size > largest) largest = size
  }
  for (const size of photo.sizes ?? []) {
    if (size instanceof Api.PhotoSize) {
      consider(toByteCount(size.size))
    } else if (size instanceof Api.PhotoSizeProgressive) {
      for (const progressive of size.sizes ?? []) consider(toByteCount(progressive))
    } else if (size instanceof Api.PhotoCachedSize) {
      consider(size.bytes?.length)
    }
  }
  return largest
}

export function extractMediaInfo(message: Api.Message): MediaInfo | undefined {
  if (!message.media) return undefined

  if (message.media instanceof Api.MessageMediaDocument) {
    const doc = message.media.document
    if (doc instanceof Api.Document) {
      const fileName = doc.attributes?.find((attr): attr is Api.DocumentAttributeFilename =>
        attr instanceof Api.DocumentAttributeFilename
      )?.fileName
      const videoAttr = doc.attributes?.find((attr): attr is Api.DocumentAttributeVideo =>
        attr instanceof Api.DocumentAttributeVideo
      )
      const isVideoNote = Boolean(videoAttr?.roundMessage)
      return {
        fileId: `${doc.id.toString()}_${doc.accessHash.toString()}_${doc.fileReference.toString('base64')}`,
        mimeType: doc.mimeType,
        fileName: fileName || `document_${doc.id.toString()}`,
        isVideoNote,
        fileSize: toByteCount(doc.size),
      }
    }
  } else if (message.media instanceof Api.MessageMediaPhoto) {
    const photo = message.media.photo
    if (photo instanceof Api.Photo) {
      return {
        fileId: `photo_${photo.id.toString()}_${photo.accessHash.toString()}_${photo.fileReference.toString('base64')}`,
        mimeType: 'image/jpeg',
        fileName: `photo_${photo.id.toString()}.jpg`,
        fileSize: getLargestPhotoSize(photo),
      }
    }
  }

  return undefined
}
