import { randomUUID } from "crypto"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { getAppUrlBaseForInternalFetch } from "@/lib/server/app-url"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { emitEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { enqueueOutboundMessage, processOutboundMessage } from "@/lib/server/outbound"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { broadcastRealtime } from "@/lib/server/realtime"
import * as repository from "@/lib/server/services/conversation.repository"
import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

const OUTBOUND_SUPPORTED_PROVIDERS = new Set<Provider>([
  Provider.telegram,
  Provider.whatsapp,
  Provider.instagram,
  Provider.facebook,
  Provider.tiktok,
  Provider.httpsms,
])

type SelectedMessage = {
  id: string
  direction: string
  text: string | null
  mediaUrl: string | null
  mediaType: string | null
  mediaGroupId: string | null
  status: string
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
    channelAccount: { userId: string | null; provider: Provider } | null
  },
  permission: "inbox:view_all" | "inbox:create_all",
) {
  const hasAllPermission = await hasPermissionForAuth(auth, permission)
  if (hasAllPermission) {
    return
  }

  const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
  const isOwnUnassigned =
    !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
  if (!isAssignedToCurrentUser && !isOwnUnassigned) {
    throw new Error("Forbidden")
  }
}

export class ConversationMessageService {
  async listMessages(auth: AuthenticatedContext, id: string, limit: number, cursor?: string) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }
    await ensureConversationAccess(auth, conversation, "inbox:view_all")

    const messages = await repository.listConversationMessages(auth.workspace.id, id, limit, cursor)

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
      throw new Error(`Outbound messaging is not supported for provider: ${conversation.channelAccount.provider}`)
    }
    if (attachments.length > 0 && conversation.channelAccount.provider === Provider.tiktok) {
      throw new Error("TikTok uchun media yuborish hozircha qo'llab-quvvatlanmaydi")
    }
    if (attachments.length > 0 && conversation.channelAccount.provider === Provider.httpsms) {
      throw new Error("SMS uchun media yuborish qo'llab-quvvatlanmaydi")
    }

    const mediaGroupId = attachments.length > 1 ? `group-${randomUUID()}` : null
    const createdMessages: SelectedMessage[] = await repository.runConversationTransaction((tx) =>
      repository.createOutboundMessages(
        {
          workspaceId: auth.workspace.id,
          conversationId: id,
          text: trimmedText,
          attachments: attachments.map((attachment) => ({
            url: attachment.url,
            mediaType: attachment.mediaType,
          })),
          mediaGroupId,
        },
        tx
      )
    )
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
      await enqueueOutboundMessage({
        workspaceId: auth.workspace.id,
        conversationId: conversation.id,
        messageId: createdMessage.id,
      })
    }

    try {
      for (const createdMessage of createdMessages) {
        await processOutboundMessage({
          workspaceId: auth.workspace.id,
          conversationId: conversation.id,
          messageId: createdMessage.id,
        })
      }
    } catch (error) {
      logger.warn(
        {
          err: error instanceof Error ? error.message : String(error),
          messageIds: createdMessages.map((item) => item.id),
        },
        "[inbox/messages] immediate queue processing failed; background worker/cron will continue"
      )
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

  async updateMessageText(messageId: string, text: string) {
    return repository.updateMessageText(messageId, text)
  }

  async softDeleteMessage(messageId: string) {
    return repository.softDeleteMessage(messageId)
  }
}

export const conversationMessageService = new ConversationMessageService()
