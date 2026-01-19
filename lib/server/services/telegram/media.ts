import { prisma } from "@/lib/server/db"
import { uploadFile } from "@/lib/server/storage"
import { logger } from "@/lib/server/logger"
import { decryptSecret } from "@/lib/server/crypto"
import type { TelegramMessage } from "./types"

export function getBotToken(encryptedToken: string): string {
  if (!encryptedToken || encryptedToken === "") {
    throw new Error("Bot token not configured")
  }
  if (encryptedToken.includes(":") && encryptedToken.split(":").length === 3) {
    return decryptSecret(encryptedToken)
  }
  return encryptedToken
}

export function getMediaInfo(message: TelegramMessage): { fileId: string; fileName: string; mediaType: string } | null {
  if (message.photo && message.photo.length > 0) {
    const bestPhoto = message.photo[message.photo.length - 1]
    return { fileId: bestPhoto.file_id, fileName: `photo_${bestPhoto.file_id}.jpg`, mediaType: "image/jpeg" }
  }
  if (message.video) {
    return { fileId: message.video.file_id, fileName: `video_${message.video.file_id}.mp4`, mediaType: message.video.mime_type || "video/mp4" }
  }
  if (message.document) {
    return { fileId: message.document.file_id, fileName: message.document.file_name || `doc_${message.document.file_id}`, mediaType: message.document.mime_type || "application/octet-stream" }
  }
  if (message.animation) {
    return { fileId: message.animation.file_id, fileName: `animation_${message.animation.file_id}.mp4`, mediaType: message.animation.mime_type || "video/mp4" }
  }
  if (message.video_note) {
    return { fileId: message.video_note.file_id, fileName: `videonote_${message.video_note.file_id}.mp4`, mediaType: "video/mp4" }
  }
  if (message.sticker) {
    return { fileId: message.sticker.file_id, fileName: `sticker_${message.sticker.file_id}.webp`, mediaType: "image/webp" }
  }
  if (message.voice) {
    return { fileId: message.voice.file_id, fileName: `voice_${message.voice.file_id}.ogg`, mediaType: message.voice.mime_type || "audio/ogg" }
  }
  if (message.audio) {
    return { fileId: message.audio.file_id, fileName: message.audio.title || `audio_${message.audio.file_id}.mp3`, mediaType: message.audio.mime_type || "audio/mpeg" }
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

  try {
    const getFileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`)
    if (!getFileRes.ok) {
      logger.error({ fileId, workspaceId }, "Failed to get telegram file info")
      return
    }

    const getFileData = await getFileRes.json()
    if (!getFileData.ok || !getFileData.result?.file_path) {
      logger.error({ fileId, workspaceId }, "Invalid telegram file response")
      return
    }

    const filePath = getFileData.result.file_path
    const telegramFileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`

    const fileRes = await fetch(telegramFileUrl)
    if (!fileRes.ok) {
      logger.error({ fileId, workspaceId }, "Failed to download telegram file")
      return
    }

    const buffer = await fileRes.arrayBuffer()
    const permanentUrl = await uploadFile(Buffer.from(buffer), fileName, mediaType)

    await prisma.message.update({
      where: { id: messageId },
      data: { mediaUrl: permanentUrl },
    })

    logger.info({ messageId, fileId, workspaceId }, "Telegram media processed successfully")
  } catch (error) {
    logger.error({ err: error, fileId, workspaceId, messageId }, "Error processing telegram media")
    throw error
  }
}
