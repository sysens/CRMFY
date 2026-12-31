import { randomUUID } from "crypto"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { getAppUrlBaseForInternalFetch } from "@/lib/server/app-url"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { emitEvent } from "@/lib/server/events"
import { isTelegramFileOfAccount } from "@/lib/server/inbox/attachment-url"
import { logger } from "@/lib/server/logger"
import { enqueueOutboundMessage } from "@/lib/server/outbound"
import { broadcastRealtime } from "@/lib/server/realtime"
import { assertConversationAccess } from "@/lib/server/services/conversation-access"
import * as repository from "@/lib/server/services/conversation.repository"
import { fillTelegramContactAvatar } from "@/lib/server/telegram/contact-avatar"
import { requestTelegramUserStatus } from "@/lib/server/telegram/contact-status"
import { markTelegramChatRead } from "@/lib/server/telegram/messaging/sender"
import { isZernioInboxAccount } from "@/lib/server/zernio-inbox-actions"
import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

const OUTBOUND_SUPPORTED_PROVIDERS = new Set<Provider>([
  Provider.telegram,
  Provider.whatsapp,
  Provider.instagram,
  Provider.facebook,
  Provider.tiktok,
  Provider.httpsms,
])

/** Telegram (without Premium) and WhatsApp. */
const CAPTION_MAX_LENGTH = 1024

type SelectedMessage = {
  id: string
  direction: string
  text: string | null
  mediaUrl: string | null
  mediaType: string | null
  mediaGroupId: string | null
  status: string
  failureReason: string | null
  createdAt: Date
  externalMessageId: string | null
  callType: string | null
  callDurationSeconds: number | null
}

type ConversationUpdateData = {
  lastMessageAt: Date
  unreadCount: number
  slaStatus: string
  slaBreachAt: null
  firstResponseAt?: Date
}

export interface ConversationSendInput {
  text: string
  attachments: Array<{
    url: string
    mediaType: string
    fileName?: string | null
  }>
}

async function ensureConversationAccess(
  auth: AuthenticatedContext,
  conversation: {
    assignedUserId: string | null
    channelAccount: { userId: string | null; members?: Array<{ userId: string }> } | null
    lead?: { ownerId: string | null } | null
    contact?: { ownerId: string | null } | null
  },
  permission: "inbox:view_all" | "inbox:create_all",
) {
  // Ro'yxat bilan bir xil qoida (ChannelAccountMember va centralized rejim egalari ham).
  await assertConversationAccess(auth, conversation, permission)
}

export class ConversationMessageService {
  async listMessages(auth: AuthenticatedContext, id: string, limit: number, cursor?: string, mediaOnly = false) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }
    await ensureConversationAccess(auth, conversation, "inbox:view_all")

    if (!cursor && !mediaOnly && conversation.channelAccount.provider === Provider.telegram) {
      const chat = [auth.workspace.id, conversation.channelAccount.id, conversation.externalChatId] as const
      void requestTelegramUserStatus(...chat)
      if (conversation.contactId) void fillTelegramContactAvatar(...chat, conversation.contactId)
    }

    const messages = await repository.listConversationMessages(auth.workspace.id, id, limit, cursor, mediaOnly)

    const hasMore = messages.length > limit
    const data = hasMore ? messages.slice(0, -1) : messages
    const nextCursor = hasMore ? data[data.length - 1]?.id ?? null : null

    return {
      messages: data.reverse(),
      nextCursor,
    }
  }

  async sendMessage(auth: AuthenticatedContext, id: string, input: ConversationSendInput, origin: string) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }
    await ensureConversationAccess(auth, conversation, "inbox:create_all")

    const trimmedText = input.text.trim()
    const attachments = input.attachments
    if (!trimmedText && attachments.length === 0) {
      throw new Error("Message content is empty")
    }
    if (!OUTBOUND_SUPPORTED_PROVIDERS.has(conversation.channelAccount.provider)) {
      throw new Error("Bu suhbatga xabar yuborib bo'lmaydi: unda faqat qo'ng'iroqlar tarixi saqlanadi")
    }
    if (
      attachments.some(
        (attachment) =>
          attachment.url.startsWith("tg://") &&
          !(
            conversation.channelAccount.provider === Provider.telegram &&
            isTelegramFileOfAccount(attachment, conversation.channelAccount.id)
          )
      )
    ) {
      throw new Error("Bu stiker yoki GIF'ni ushbu suhbatga yuborib bo'lmaydi")
    }
    if (attachments.length > 0 && conversation.channelAccount.provider === Provider.tiktok) {
      throw new Error("TikTok uchun media yuborish hozircha qo'llab-quvvatlanmaydi")
    }
    if (attachments.length > 0 && conversation.channelAccount.provider === Provider.httpsms) {
      throw new Error("SMS uchun media yuborish qo'llab-quvvatlanmaydi")
    }

    const mediaGroupId = attachments.length > 1 ? `group-${randomUUID()}` : null
    // Zernio va Instagram fayl va izohni ikkita alohida xabar qilib yetkazadi: har birining o'z ID'si
    // va holati bo'lmasa, izoh sync'da takrorlanadi yoki yetib bormagani ko'rinmaydi.
    // Telegram va WhatsApp esa limitdan uzun izohli faylni umuman qabul qilmaydi.
    const isCaptionSentSeparately =
      isZernioInboxAccount(conversation.channelAccount) ||
      conversation.channelAccount.provider === Provider.instagram ||
      ((conversation.channelAccount.provider === Provider.telegram ||
        conversation.channelAccount.provider === Provider.whatsapp) &&
        trimmedText.length > CAPTION_MAX_LENGTH)
    const parts =
      trimmedText && attachments.length > 0 && isCaptionSentSeparately
        ? [
            { text: "", attachments },
            { text: trimmedText, attachments: [] },
          ]
        : [{ text: trimmedText, attachments }]
    const createdMessages: SelectedMessage[] = await repository.runConversationTransaction(async (tx) => {
      const created: SelectedMessage[] = []
      for (const part of parts) {
        created.push(
          ...(await repository.createOutboundMessages(
            {
              workspaceId: auth.workspace.id,
              conversationId: id,
              text: part.text,
              attachments: part.attachments.map((attachment) => ({
                url: attachment.url,
                mediaType: attachment.mediaType,
              })),
              mediaGroupId,
            },
            tx
          ))
        )
      }
      return created
    })
    const latestCreatedMessage = createdMessages[createdMessages.length - 1]
    if (!latestCreatedMessage) {
      throw new Error("Message creation failed")
    }

    const updateData: ConversationUpdateData = {
      lastMessageAt: latestCreatedMessage.createdAt,
      unreadCount: 0,
      slaStatus: "ok",
      slaBreachAt: null,
    }
    const isFirstResponse = !conversation.firstResponseAt
    if (isFirstResponse) {
      updateData.firstResponseAt = latestCreatedMessage.createdAt
    }

    await repository.updateConversationAfterSend(id, updateData)

    await invalidateConversationsCache(auth.workspace.id)

    // Javob berilgan chat Telegram'ning o'zida ham o'qilgan bo'lsin
    if (conversation.unreadCount > 0 && conversation.channelAccount.provider === Provider.telegram) {
      void markTelegramChatRead(conversation.channelAccount.id, conversation.externalChatId, auth.workspace.id).catch(
        (error: unknown) => logger.warn({ err: error, conversationId: id }, "[inbox/messages] mark-read failed")
      )
    }

    const realtimeMessageItems = createdMessages.map((createdMessage) => ({
      conversationId: id,
      messageId: createdMessage.id,
      message: createdMessage,
    }))

    broadcastRealtime(auth.workspace.id, {
      type: "message.created",
      payload:
        realtimeMessageItems.length === 1
          ? realtimeMessageItems[0]
          : {
              items: realtimeMessageItems,
            },
    })

    broadcastRealtime(auth.workspace.id, {
      type: "conversation_updated",
      payload: {
        conversationId: id,
        unreadCount: 0,
      },
    })

    if (isFirstResponse) {
      await emitEvent({
        name: "chat.accepted",
        workspaceId: auth.workspace.id,
        entityType: TimelineEntityType.conversation,
        entityId: id,
        payload: {
          conversationId: id,
          messageId: latestCreatedMessage.id,
          assignedUserId: conversation.assignedUserId ?? auth.user.id,
          dealId: conversation.dealId,
          leadId: conversation.leadId,
        },
      })
    }

    for (const createdMessage of createdMessages) {
      try {
        await enqueueOutboundMessage({
          workspaceId: auth.workspace.id,
          conversationId: conversation.id,
          messageId: createdMessage.id,
        })
      } catch (error) {
        // Xabar "failed" deb belgilandi: javobda shu holat qaytadi va uni qayta yuborish mumkin.
        logger.error({ err: error, messageId: createdMessage.id }, "[inbox/messages] failed to enqueue message")
      }
    }

    const shouldSelfTriggerQueue = process.env.ENABLE_OUTBOUND_QUEUE_SELF_TRIGGER === "true"
    const baseUrl = shouldSelfTriggerQueue ? getAppUrlBaseForInternalFetch(origin) : ""
    const cronSecret = process.env.CRON_SECRET
    if (shouldSelfTriggerQueue && baseUrl && cronSecret) {
      const url = `${baseUrl}/api/cron/process-queues`
      fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${cronSecret}`,
          "X-Cron-Secret": cronSecret,
        },
      })
        .then((response) => {
          if (!response.ok) {
            logger.warn(
              {
                status: response.status,
                statusText: response.statusText,
                messageIds: createdMessages.map((item) => item.id),
              },
              "[inbox/messages] process-queues returned non-OK; queue worker will continue retries"
            )
          }
        })
        .catch((error: Error) => {
          logger.warn(
            {
              err: error.message,
              messageIds: createdMessages.map((item) => item.id),
            },
            "[inbox/messages] process-queues trigger failed; queue worker will continue retries"
          )
        })
    }

    const latestMessages = await repository.findMessagesByIds(createdMessages.map((item) => item.id))

    return {
      messages: latestMessages.length > 0 ? latestMessages : createdMessages,
      message:
        latestMessages.length > 0
          ? latestMessages[latestMessages.length - 1]
          : latestCreatedMessage,
    }
  }

  /** Yuborilmagan xabarni qayta navbatga qo'yadi; xabar "failed" holatida bo'lmasa false qaytaradi. */
  async resendMessage(auth: AuthenticatedContext, id: string, messageId: string): Promise<boolean> {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)
    if (!conversation) {
      throw new Error("Conversation not found")
    }
    await ensureConversationAccess(auth, conversation, "inbox:create_all")

    if (!(await repository.markFailedMessagePending(auth.workspace.id, id, messageId))) {
      return false
    }

    void broadcastRealtime(auth.workspace.id, {
      type: "message.sent",
      payload: { conversationId: id, messageId, status: "pending" },
    }).catch((error: unknown) => {
      logger.warn({ err: error, messageId }, "[inbox/messages] resend broadcast failed")
    })
    await enqueueOutboundMessage({ workspaceId: auth.workspace.id, conversationId: id, messageId })
    return true
  }

  async softDeleteMessage(messageId: string) {
    return repository.softDeleteMessage(messageId)
  }
}

export const conversationMessageService = new ConversationMessageService()
