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

/** Rounded to 10 cm: Telegram gives 41.311081 back as 41.31108099999999, and the CRM compares the texts. */
function mapUrl(point: Api.TypeGeoPoint): string {
  if (!(point instanceof Api.GeoPoint)) return ''
  return `https://www.google.com/maps?q=${Number(point.lat.toFixed(6))},${Number(point.long.toFixed(6))}`
}

/** A live location ends `period` seconds after it was sent; Telegram's largest number means "until turned off". */
const LIVE_LOCATION_FOREVER = 0x7fffffff

/** The CRM reads the end and the last move of a live location from the link (components/inbox/location.ts). */
function describeLiveLocation(
  { geo, period, heading }: Api.MessageMediaGeoLive,
  { date, editDate }: Pick<Api.Message, 'date' | 'editDate'>
): string {
  const url = mapUrl(geo)
  if (!url) return 'Jonli joylashuv'
  const details = new URLSearchParams({
    live: period === LIVE_LOCATION_FOREVER ? 'forever' : String(date + period),
    at: String(editDate ?? date),
    ...(heading ? { heading: String(heading) } : {}),
  })
  return `Jonli joylashuv: ${url}#${details}`
}

type TextSource = Pick<Api.Message, 'message' | 'media' | 'date' | 'editDate'>

/** Readable text for media that has no file: shared contacts, locations and polls. */
function describeMediaAsText({ media, ...message }: TextSource): string {
  if (media instanceof Api.MessageMediaContact) {
    // Telegram sends the number without a plus; other countries are left as they arrive.
    const phone = /^998\d{9}$/.test(media.phoneNumber) ? `+${media.phoneNumber}` : media.phoneNumber
    return `Kontakt: ${[media.firstName, media.lastName, phone].filter(Boolean).join(' ')}`
  }
  if (media instanceof Api.MessageMediaVenue) {
    const place = [media.title, media.address].filter(Boolean).join(', ')
    return `Joylashuv: ${[place, mapUrl(media.geo)].filter(Boolean).join('\n')}`
  }
  if (media instanceof Api.MessageMediaGeoLive) return describeLiveLocation(media, message)
  if (media instanceof Api.MessageMediaGeo) {
    return `Joylashuv: ${mapUrl(media.geo)}`.trim()
  }
  if (media instanceof Api.MessageMediaPoll) {
    return `So'rovnoma: ${media.poll.question.text}`
  }
  return ''
}

export function getMessageText(message: TextSource): string {
  return message.message || describeMediaAsText(message)
}

/** The id parseMediaLocation() reads. A video can only be rewound while it loads when its size is known. */
export function getDocumentFileId(doc: Api.Document): string {
  const fileSize = toByteCount(doc.size)
  const fileId = `${doc.id.toString()}_${doc.accessHash.toString()}_${doc.fileReference.toString('base64')}`
  return fileSize ? `${fileId}_${fileSize}` : fileId
}

/** A GIF is a silent mp4 and a moving sticker may be a webm: by MIME type alone both are ordinary videos. */
export function getDocumentMediaType(doc: Api.Document): string {
  const has = (type: new (...args: never[]) => Api.TypeDocumentAttribute) =>
    doc.attributes?.some((attribute) => attribute instanceof type)
  if (doc.mimeType === 'video/webm' && has(Api.DocumentAttributeSticker)) return 'video_sticker'
  if (doc.mimeType === 'video/mp4' && has(Api.DocumentAttributeAnimated)) return 'animation'
  return doc.mimeType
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
      return {
        fileId: getDocumentFileId(doc),
        mimeType: getDocumentMediaType(doc),
        fileName: fileName || `document_${doc.id.toString()}`,
        isVideoNote: Boolean(videoAttr?.roundMessage),
        fileSize: toByteCount(doc.size),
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
