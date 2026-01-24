import { logger } from "@/lib/server/logger"
import type { TelegramMessage } from "./types"

const MAX_FILE_SIZE_MB = 20
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024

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


