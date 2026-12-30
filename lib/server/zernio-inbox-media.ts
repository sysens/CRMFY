import { createHash } from "node:crypto"

import { logger } from "@/lib/server/logger"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"
import {
  getInboxMessageAttachmentUrl,
  ZernioInboxRateLimitError,
  type ZernioInboxMessage,
} from "@/lib/server/zernio-inbox-client"
import {
  zernioMessageContentFromMessage,
  zernioPrimaryAttachmentIndex,
  type ZernioMessagePart,
  type ZernioSyncChannelAccount,
} from "@/lib/server/zernio-inbox-persistence"

const COPY_CONCURRENCY = 4
// shortcut: oldin ko'chmay qolgan fayllardan har sync'da faqat eng yangi 5 tasi qayta uriniladi,
// butun tarixni ko'chirish kerak bo'lsa alohida backfill yozing.
const MAX_RETRIED_COPIES = 5

function hasFile(message: ZernioInboxMessage): boolean {
  // "fallback" - mijoz yuborgan sayt havolasi, fayl emas: ixtiyoriy manzilni serverda yuklab olmaymiz.
  if (message.attachments?.[zernioPrimaryAttachmentIndex(message)]?.type === "fallback") return false
  return Boolean(zernioMessageContentFromMessage(message).mediaUrl)
}

/**
 * Zernio media havolalari imzolangan va muddati tugaydi, shuning uchun xabar birinchi marta
 * saqlanishidan oldin faylni o'z storage'imizga ko'chiramiz.
 *
 * @returns xabar ID'si -> saqlangan fayl URL'i. Ko'chmagan fayl natijada bo'lmaydi.
 */
export async function copyZernioMessageMedia(input: {
  apiKey: string
  socialAccountId: string
  account: ZernioSyncChannelAccount
  zernioConversationId: string
  messages: ZernioMessagePart[]
  /** Saqlangan, lekin fayli hali vaqtinchalik havolada turgan xabarlar (eskisidan yangisiga). */
  retryMessages: ZernioMessagePart[]
  heartbeat?: () => Promise<void>
}): Promise<Map<string, string>> {
  const copied = new Map<string, string>()
  if (!process.env.R2_BUCKET_NAME) return copied

  // Limit tugagan bo'lsa qolgan fayllar uchun yangi havola so'ramaymiz.
  let canRefresh = true

  async function freshUrl(message: ZernioMessagePart): Promise<string | null> {
    const { messageId, index } = message.attachmentSource ?? {
      messageId: message.id,
      index: zernioPrimaryAttachmentIndex(message),
    }
    if (!canRefresh || index < 0) return null
    try {
      return await getInboxMessageAttachmentUrl(
        input.apiKey,
        input.zernioConversationId,
        messageId,
        index,
        input.socialAccountId
      )
    } catch (error) {
      if (error instanceof ZernioInboxRateLimitError) canRefresh = false
      logger.warn({ err: error, messageId: message.id }, "[zernio] attachment url refresh failed")
      return null
    }
  }

  async function copy(message: ZernioMessagePart): Promise<void> {
    const { mediaUrl, mediaType } = zernioMessageContentFromMessage(message)
    if (!mediaUrl) return

    const upload = (remoteUrl: string) =>
      uploadRemoteMediaToR2({
        workspaceId: input.account.workspaceId,
        provider: input.account.provider,
        remoteUrl,
        mediaTypeHint: mediaType,
        // Storage kaliti 80 belgida kesiladi, Instagram ID'lari esa uzun va boshi bir xil.
        sourceId: createHash("sha256").update(message.id).digest("hex"),
        folder: "inbound",
      })

    let stored = await upload(mediaUrl)
    if (!stored) {
      const refreshed = await freshUrl(message)
      if (refreshed) stored = await upload(refreshed)
    }
    if (stored) copied.set(message.id, stored.url)
  }

  const withMedia = [
    ...input.messages.filter(hasFile),
    ...input.retryMessages.filter(hasFile).slice(-MAX_RETRIED_COPIES),
  ]
  for (let start = 0; start < withMedia.length; start += COPY_CONCURRENCY) {
    await input.heartbeat?.()
    await Promise.all(withMedia.slice(start, start + COPY_CONCURRENCY).map(copy))
  }
  return copied
}
