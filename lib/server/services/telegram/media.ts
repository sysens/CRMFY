import { prisma } from "@/lib/server/db"
import { uploadFile } from "@/lib/server/storage"
import { logger } from "@/lib/server/logger"
import { decryptSecret } from "@/lib/server/crypto"
import type { TelegramMessage } from "./types"

const MAX_RETRIES = 3
const RETRY_DELAYS = [1000, 3000, 5000]
const MAX_FILE_SIZE_MB = 20
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024

async function fetchWithRetry(
  url: string,
  context: { fileId: string; workspaceId: string },
  retryCount = 0
): Promise<Response> {
  try {
    const response = await fetch(url)
    if (!response.ok) {
      if (response.status === 429 || response.status >= 500) {
        if (retryCount < MAX_RETRIES) {
          const delay = RETRY_DELAYS[retryCount] || 5000
          logger.warn({ ...context, status: response.status, retryCount }, `Telegram API error, retrying in ${delay}ms`)
          await new Promise(resolve => setTimeout(resolve, delay))
          return fetchWithRetry(url, context, retryCount + 1)
        }
      }
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }
    return response
  } catch (error) {
    if (retryCount < MAX_RETRIES && error instanceof Error && 
        (error.message.includes('ECONNRESET') || error.message.includes('ETIMEDOUT') || error.message.includes('fetch failed'))) {
      const delay = RETRY_DELAYS[retryCount] || 5000
      logger.warn({ ...context, error: error.message, retryCount }, `Network error, retrying in ${delay}ms`)
      await new Promise(resolve => setTimeout(resolve, delay))
      return fetchWithRetry(url, context, retryCount + 1)
    }
    throw error
  }
}

export function getBotToken(encryptedToken: string): string {
  if (!encryptedToken || encryptedToken === "") {
    throw new Error("Bot token not configured")
  }
  if (encryptedToken.includes(":") && encryptedToken.split(":").length === 3) {
    return decryptSecret(encryptedToken)
  }
  return encryptedToken
}

export function getMediaInfo(message: TelegramMessage): { fileId: string; fileName: string; mediaType: string; fileSize?: number } | null {
  if (message.photo && message.photo.length > 0) {
    const bestPhoto = message.photo[message.photo.length - 1]
    return { 
      fileId: bestPhoto.file_id, 
      fileName: `photo_${bestPhoto.file_id}.jpg`, 
      mediaType: "image/jpeg",
      fileSize: bestPhoto.file_size,
    }
  }
  if (message.video) {
    if (message.video.file_size && message.video.file_size > MAX_FILE_SIZE_BYTES) {
      logger.warn({ fileSize: message.video.file_size }, "Video file too large, skipping")
      return null
    }
    return { 
      fileId: message.video.file_id, 
      fileName: `video_${message.video.file_id}.mp4`, 
      mediaType: message.video.mime_type || "video/mp4",
      fileSize: message.video.file_size,
    }
  }
  if (message.document) {
    if (message.document.file_size && message.document.file_size > MAX_FILE_SIZE_BYTES) {
      logger.warn({ fileSize: message.document.file_size }, "Document file too large, skipping")
      return null
    }
    return { 
      fileId: message.document.file_id, 
      fileName: message.document.file_name || `doc_${message.document.file_id}`, 
      mediaType: message.document.mime_type || "application/octet-stream",
      fileSize: message.document.file_size,
    }
  }
  if (message.animation) {
    if (message.animation.file_size && message.animation.file_size > MAX_FILE_SIZE_BYTES) {
      logger.warn({ fileSize: message.animation.file_size }, "Animation file too large, skipping")
      return null
    }
    return { 
      fileId: message.animation.file_id, 
      fileName: `animation_${message.animation.file_id}.mp4`, 
      mediaType: message.animation.mime_type || "video/mp4",
      fileSize: message.animation.file_size,
    }
  }
  if (message.video_note) {
    if (message.video_note.file_size && message.video_note.file_size > MAX_FILE_SIZE_BYTES) {
      logger.warn({ fileSize: message.video_note.file_size }, "Video note file too large, skipping")
      return null
    }
    return { 
      fileId: message.video_note.file_id, 
      fileName: `videonote_${message.video_note.file_id}.mp4`, 
      mediaType: "video/mp4",
      fileSize: message.video_note.file_size,
    }
  }
  if (message.sticker) {
    return { 
      fileId: message.sticker.file_id, 
      fileName: `sticker_${message.sticker.file_id}.webp`, 
      mediaType: "image/webp",
      fileSize: message.sticker.file_size,
    }
  }
  if (message.voice) {
    return { 
      fileId: message.voice.file_id, 
      fileName: `voice_${message.voice.file_id}.ogg`, 
      mediaType: message.voice.mime_type || "audio/ogg",
      fileSize: message.voice.file_size,
    }
  }
  if (message.audio) {
    if (message.audio.file_size && message.audio.file_size > MAX_FILE_SIZE_BYTES) {
      logger.warn({ fileSize: message.audio.file_size }, "Audio file too large, skipping")
      return null
    }
    return { 
      fileId: message.audio.file_id, 
      fileName: message.audio.title || `audio_${message.audio.file_id}.mp3`, 
      mediaType: message.audio.mime_type || "audio/mpeg",
      fileSize: message.audio.file_size,
    }
  }
  return null
}

export async function processMediaWorker(data: {
  workspaceId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
  botToken: string
}) {
  const { workspaceId, messageId, fileId, fileName, mediaType, botToken } = data
  const context = { fileId, workspaceId }

  try {
    const getFileRes = await fetchWithRetry(
      `https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`,
      context
    )

    const getFileData = await getFileRes.json()
    if (!getFileData.ok || !getFileData.result?.file_path) {
      logger.error({ fileId, workspaceId }, "Invalid telegram file response")
      return
    }

    const filePath = getFileData.result.file_path
    const telegramFileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`

    const fileRes = await fetchWithRetry(telegramFileUrl, context)

    const buffer = await fileRes.arrayBuffer()
    const permanentUrl = await uploadFile(Buffer.from(buffer), fileName, mediaType)

    await prisma.message.update({
      where: { id: messageId },
      data: { mediaUrl: permanentUrl },
    })

    logger.info({ messageId, fileId, workspaceId }, "Telegram media processed successfully")
  } catch (error) {
    logger.error({ err: error, fileId, workspaceId, messageId }, "Error processing telegram media after retries")
    throw error
  }
}
