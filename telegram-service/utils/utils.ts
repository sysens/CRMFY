import { Api } from 'telegram'
import { MediaInfo, TelegramError } from './types'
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
      }
    }
  } else if (message.media instanceof Api.MessageMediaPhoto) {
    const photo = message.media.photo
    if (photo instanceof Api.Photo) {
      return {
        fileId: `photo_${photo.id.toString()}_${photo.accessHash.toString()}_${photo.fileReference.toString('base64')}`,
        mimeType: 'image/jpeg',
        fileName: `photo_${photo.id.toString()}.jpg`,
      }
    }
  }

  return undefined
}
