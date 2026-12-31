import { Api } from 'telegram'
import { MediaInfo } from './types'
import { isAuthError as isAuthErrorFromHandler } from './error-handler'

export { isAuthErrorFromHandler as isAuthError }

/** Telegram's own service account: it delivers login codes, which must never reach the shared inbox. */
export const TELEGRAM_SERVICE_USER_ID = '777000'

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

/** Largest of a photo's size variants by bytes; `type` is what a download request asks for. */
export function getLargestPhotoSize(photo: Api.Photo): { type: string; bytes: number } | undefined {
  let largest: { type: string; bytes: number } | undefined
  const consider = (type: string, bytes: number | undefined) => {
    if (bytes === undefined) return
    if (largest === undefined || bytes > largest.bytes) largest = { type, bytes }
  }
  for (const size of photo.sizes ?? []) {
    if (size instanceof Api.PhotoSize) {
      consider(size.type, toByteCount(size.size))
    } else if (size instanceof Api.PhotoSizeProgressive) {
      for (const progressive of size.sizes ?? []) consider(size.type, toByteCount(progressive))
    } else if (size instanceof Api.PhotoCachedSize) {
      consider(size.type, size.bytes?.length)
    }
  }
  return largest
}

function mapUrl(point: Api.TypeGeoPoint): string {
  return point instanceof Api.GeoPoint ? `https://www.google.com/maps?q=${point.lat},${point.long}` : ''
}

/** Readable text for media that has no file: shared contacts, locations and polls. */
function describeMediaAsText(media: Api.TypeMessageMedia | undefined): string {
  if (media instanceof Api.MessageMediaContact) {
    // Telegram sends the number without a plus; other countries are left as they arrive.
    const phone = /^998\d{9}$/.test(media.phoneNumber) ? `+${media.phoneNumber}` : media.phoneNumber
    return `Kontakt: ${[media.firstName, media.lastName, phone].filter(Boolean).join(' ')}`
  }
  if (media instanceof Api.MessageMediaVenue) {
    const place = [media.title, media.address].filter(Boolean).join(', ')
    return `Joylashuv: ${[place, mapUrl(media.geo)].filter(Boolean).join('\n')}`
  }
  if (media instanceof Api.MessageMediaGeo || media instanceof Api.MessageMediaGeoLive) {
    return `Joylashuv: ${mapUrl(media.geo)}`.trim()
  }
  if (media instanceof Api.MessageMediaPoll) {
    return `So'rovnoma: ${media.poll.question.text}`
  }
  return ''
}

export function getMessageText(message: Pick<Api.Message, 'message' | 'media'>): string {
  return message.message || describeMediaAsText(message.media)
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
      const fileSize = toByteCount(doc.size)
      const fileId = `${doc.id.toString()}_${doc.accessHash.toString()}_${doc.fileReference.toString('base64')}`
      return {
        // A video can only be played before it is complete (and rewound) when its size is known.
        fileId: fileSize ? `${fileId}_${fileSize}` : fileId,
        mimeType: doc.mimeType,
        fileName: fileName || `document_${doc.id.toString()}`,
        isVideoNote,
        fileSize,
      }
    }
  } else if (message.media instanceof Api.MessageMediaPhoto) {
    const photo = message.media.photo
    if (photo instanceof Api.Photo) {
      const largest = getLargestPhotoSize(photo)
      const fileId = `photo_${photo.id.toString()}_${photo.accessHash.toString()}_${photo.fileReference.toString('base64')}`
      return {
        // Which sizes exist depends on the photo, and Telegram rejects a request for a missing one.
        fileId: largest ? `${fileId}_${largest.type}` : fileId,
        mimeType: 'image/jpeg',
        fileName: `photo_${photo.id.toString()}.jpg`,
        fileSize: largest?.bytes,
      }
    }
  }

  return undefined
}
