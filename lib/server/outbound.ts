import { randomUUID } from "crypto"

import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"
import { logger } from "./logger"
import { emitEvent, recordTimelineEvent } from "./events"
import { broadcastRealtime } from "./realtime"
import { createQueue } from "./queue"
import { sendTelegramMessage } from "./telegram"
import {
  createWhatsAppClient,
  getConnectedClient as getWhatsAppClient,
  sendWhatsAppMessage,
  waitForWhatsAppClientConnected,
} from "./whatsapp-client"
import {
  isWhatsAppServiceConfigured,
  sendWhatsAppMessageViaService,
} from "./whatsapp-service"
import { decryptSecret } from "./crypto"
import { sendHttpsmsMessage } from "./httpsms-client"
import { redis } from "./redis"
import {
  isZernioInboxAccount,
  sendZernioConversationMessage,
} from "./zernio-inbox-actions"

export const OUTBOUND_MESSAGE_QUEUE = "outbound-messages"
const OUTBOUND_MESSAGE_LOCK_TTL_SECONDS = 300
const OUTBOUND_MESSAGE_LOCK_PREFIX = "lock:outbound-message:"

export type OutboundMessageJob = {
  workspaceId: string
  conversationId: string
  messageId: string
  [key: string]: string
}

function buildMetaAttachmentPayload(media: { url: string; mediaType: string }) {
  const attachmentType = media.mediaType.startsWith("image/")
    ? "image"
    : media.mediaType.startsWith("video/")
      ? "video"
      : media.mediaType.startsWith("audio/")
        ? "audio"
        : "file"

  return {
    attachment: {
      type: attachmentType,
      payload: {
        url: media.url,
        is_reusable: true,
      },
    },
  }
}

const outboundQueue = createQueue<OutboundMessageJob>(OUTBOUND_MESSAGE_QUEUE)

type OutboundMessageLock = {
  key: string
  token: string
}

async function acquireOutboundMessageLock(messageId: string): Promise<OutboundMessageLock | null> {
  const key = `${OUTBOUND_MESSAGE_LOCK_PREFIX}${messageId}`
  const token = randomUUID()
  const result = await redis.set(key, token, {
    ex: OUTBOUND_MESSAGE_LOCK_TTL_SECONDS,
    nx: true,
  })

  return result === "OK" ? { key, token } : null
}

async function releaseOutboundMessageLock(lock: OutboundMessageLock): Promise<void> {
  try {
    await redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      [lock.key],
      [lock.token]
    )
  } catch (error) {
    logger.warn({ err: error, key: lock.key }, "[outbound] failed to release message lock")
  }
}

export async function enqueueOutboundMessage(job: OutboundMessageJob) {
  await outboundQueue.add("send", job, {
    maxAttempts: 3,
  })
}

export async function processOutboundMessage(job: OutboundMessageJob) {
  const message = await prisma.message.findFirst({
    where: {
      id: job.messageId,
      workspaceId: job.workspaceId,
      conversationId: job.conversationId,
    },
    include: {
      conversation: {
        include: { channelAccount: true },
      },
    },
  })

  if (!message || !message.conversation || !message.conversation.channelAccount) {
    logger.warn({ job }, "[outbound] message or conversation missing")
    return
  }
  if (message.status !== "pending") {
    logger.debug({ messageId: message.id, status: message.status }, "[outbound] skip non-pending message")
    return
  }

  const lock = await acquireOutboundMessageLock(message.id)
  if (!lock) {
    logger.warn({ messageId: message.id, queueJob: job }, "[outbound] message is already being processed")
    throw new Error("outbound_message_already_processing")
  }

  try {
    const conversation = message.conversation
    const provider = conversation.channelAccount.provider

    if (
      (provider === Provider.instagram || provider === Provider.facebook) &&
      isZernioInboxAccount(conversation.channelAccount)
    ) {
    try {
      const result = await sendZernioConversationMessage({
        account: conversation.channelAccount,
        conversationId: conversation.externalChatId,
        text: message.text,
        mediaUrl: message.mediaUrl,
        mediaType: message.mediaType,
      })
      const externalMessageId = result?.data?.messageId ?? message.id

      await prisma.message.update({
        where: { id: message.id },
        data: {
          status: "sent",
          externalMessageId,
        },
      })

      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: message.createdAt },
      })

      await recordTimelineEvent({
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "conversation.message_sent",
        payload: {
          provider,
          messageId: message.id,
          externalMessageId,
          text: message.text,
        },
      })

      await emitEvent({
        name: "message.sent",
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          channel: provider,
        },
      })

      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "sent",
        },
      })

      return
    } catch (err) {
      logger.error({ job, err }, "[outbound] zernio inbox send failed")
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw err
    }
    } else if (provider === Provider.telegram) {
      try {
      const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
      const textToSend = message.text.length > MAX_TELEGRAM_MESSAGE_LENGTH 
        ? message.text.slice(0, MAX_TELEGRAM_MESSAGE_LENGTH - 3) + '...'
        : message.text

      const result = await sendTelegramMessage(
        conversation.channelAccount.id,
        conversation.externalChatId,
        textToSend,
        message.mediaUrl ? { url: message.mediaUrl } : undefined
      )

      if (!result || !result.id) {
        throw new Error("Failed to send telegram message: no result")
      }

        await prisma.message.update({
          where: { id: message.id },
          data: {
            status: "sent",
            externalMessageId: result.externalMessageId?.toString() || result.id,
          },
        })

        await prisma.conversation.update({
          where: { id: conversation.id },
          data: { lastMessageAt: message.createdAt },
        })

        await recordTimelineEvent({
          workspaceId: job.workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: conversation.id,
          type: "conversation.message_sent",
          payload: {
            provider: "telegram",
            messageId: message.id,
            externalMessageId: result.externalMessageId?.toString() || result.id,
            text: message.text,
          },
        })

        await emitEvent({
          name: "message.sent",
          workspaceId: job.workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: conversation.id,
          payload: {
            conversationId: conversation.id,
            messageId: message.id,
            channel: Provider.telegram,
          },
        })

        broadcastRealtime(job.workspaceId, {
          type: "message.sent",
          payload: {
            conversationId: conversation.id,
            messageId: message.id,
            status: "sent",
          },
        })

        return
      } catch (err) {
      logger.error({ job, err }, "[outbound] send failed")
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw err
    }
    } else if (provider === Provider.whatsapp) {
    try {
      let externalMessageId: string | undefined

      if (isWhatsAppServiceConfigured()) {
        const result = await sendWhatsAppMessageViaService(
          conversation.channelAccount.id,
          conversation.externalChatId,
          message.text,
          message.mediaUrl && message.mediaType
            ? {
                url: message.mediaUrl,
                mediaType: message.mediaType,
              }
            : undefined
        )
        externalMessageId = result.messageId
      } else {
        let client = await getWhatsAppClient(conversation.channelAccount.id)

        if (!client) {
          await createWhatsAppClient(conversation.channelAccount.id, job.workspaceId).catch(() => {})
          client = await waitForWhatsAppClientConnected(conversation.channelAccount.id, 20000)
        }

        if (!client) {
          throw new Error("WhatsApp client not connected")
        }

        const result = await sendWhatsAppMessage(
          conversation.channelAccount.id,
          conversation.externalChatId,
          message.text,
          message.mediaUrl && message.mediaType
            ? {
                url: message.mediaUrl,
                mediaType: message.mediaType,
              }
            : undefined
        )
        externalMessageId = result?.key?.id || undefined
      }

      if (externalMessageId) {
        await prisma.message.update({
          where: { id: message.id },
          data: {
            status: "sent",
            externalMessageId,
          },
        })

        await prisma.conversation.update({
          where: { id: conversation.id },
          data: { lastMessageAt: message.createdAt },
        })

        await recordTimelineEvent({
          workspaceId: job.workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: conversation.id,
          type: "conversation.message_sent",
          payload: {
            provider: "whatsapp",
            messageId: message.id,
            externalMessageId,
            text: message.text,
          },
        })

        await emitEvent({
          name: "message.sent",
          workspaceId: job.workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: conversation.id,
          payload: {
            conversationId: conversation.id,
            messageId: message.id,
            channel: Provider.whatsapp,
          },
        })

        broadcastRealtime(job.workspaceId, {
          type: "message.sent",
          payload: {
            conversationId: conversation.id,
            messageId: message.id,
            status: "sent",
          },
        })

        return
      }

      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw new Error("whatsapp_send_failed")
    } catch (err) {
      logger.error({ job, err }, "[outbound] whatsapp send failed")
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw err
    }
    } else if (provider === Provider.httpsms) {
    try {
      if (!conversation.channelAccount.accessTokenEncrypted) {
        throw new Error("httpsms api key missing")
      }
      let apiKey = conversation.channelAccount.accessTokenEncrypted
      try {
        apiKey = decryptSecret(conversation.channelAccount.accessTokenEncrypted)
      } catch {
        // use raw if decryption fails
      }

      const creds = conversation.channelAccount.credentials as { encrypted?: boolean; phoneNumber?: string } | null
      const from = conversation.channelAccount.externalId || creds?.phoneNumber
      if (!from) {
        throw new Error("httpsms phone number missing")
      }

      const requestId = message.id
      const result = await sendHttpsmsMessage({
        apiKey,
        from,
        to: conversation.externalChatId,
        content: message.text,
        encrypted: creds?.encrypted ?? false,
        requestId,
      })

      const externalMessageId = result.id || result.requestId || requestId

      await prisma.message.update({
        where: { id: message.id },
        data: {
          status: "sent",
          externalMessageId,
        },
      })

      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: message.createdAt },
      })

      await recordTimelineEvent({
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "conversation.message_sent",
        payload: {
          provider: "httpsms",
          messageId: message.id,
          externalMessageId,
          text: message.text,
        },
      })

      await emitEvent({
        name: "message.sent",
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          channel: Provider.httpsms,
        },
      })

      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "sent",
        },
      })

      return
    } catch (err) {
      logger.error({ job, err }, "[outbound] httpsms send failed")
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw err
    }
    } else if (provider === Provider.instagram) {
    try {
      const creds = conversation.channelAccount.credentials as {
        igUserId?: string
        instagramAccountId?: string
      } | null
      const igUserId =
        creds?.igUserId ||
        creds?.instagramAccountId ||
        conversation.channelAccount.externalId ||
        undefined
      if (!igUserId || !conversation.channelAccount.accessTokenEncrypted) {
        throw new Error("Instagram credentials missing")
      }

      let accessToken = conversation.channelAccount.accessTokenEncrypted
      try {
        accessToken = decryptSecret(conversation.channelAccount.accessTokenEncrypted)
      } catch {
        // use raw if decryption fails
      }

      const recipientId = conversation.externalChatId

      const res = await fetch(
        `https://graph.facebook.com/v21.0/${igUserId}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            recipient: { id: recipientId },
            message:
              message.mediaUrl && message.mediaType
                ? buildMetaAttachmentPayload({
                    url: message.mediaUrl,
                    mediaType: message.mediaType,
                  })
                : { text: message.text },
          }),
        }
      )

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        const errMsg = (errBody as { error?: { message?: string } }).error?.message || "Instagram send failed"
        throw new Error(errMsg)
      }

      const resData = await res.json() as { message_id?: string }

      await prisma.message.update({
        where: { id: message.id },
        data: {
          status: "sent",
          externalMessageId: resData.message_id,
        },
      })

      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: message.createdAt },
      })

      await recordTimelineEvent({
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "conversation.message_sent",
        payload: {
          provider: "instagram",
          messageId: message.id,
          externalMessageId: resData.message_id,
          text: message.text,
        },
      })

      await emitEvent({
        name: "message.sent",
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          channel: Provider.instagram,
        },
      })

      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "sent",
        },
      })

      return
    } catch (err) {
      logger.error({ job, err }, "[outbound] instagram send failed")
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw err
    }
    } else if (provider === Provider.tiktok) {
    try {
      if (message.mediaUrl) {
        throw new Error("TikTok media outbound is not supported yet")
      }

      if (!conversation.channelAccount.accessTokenEncrypted) {
        throw new Error("TikTok access token missing")
      }
      if (!conversation.channelAccount.externalId) {
        throw new Error("TikTok Business ID missing")
      }

      let accessToken = conversation.channelAccount.accessTokenEncrypted
      try {
        accessToken = decryptSecret(conversation.channelAccount.accessTokenEncrypted)
      } catch {
        // use raw token value if decryption fails
      }

      const { sendTikTokMessage } = await import("./tiktok-client")
      const result = await sendTikTokMessage(
        accessToken,
        conversation.channelAccount.externalId,
        conversation.externalChatId,
        message.text
      )

      await prisma.message.update({
        where: { id: message.id },
        data: {
          status: "sent",
          externalMessageId: result?.message_id?.toString(),
        },
      })

      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: message.createdAt },
      })

      await recordTimelineEvent({
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "conversation.message_sent",
        payload: {
          provider: "tiktok",
          messageId: message.id,
          externalMessageId: result?.message_id?.toString(),
          text: message.text,
        },
      })

      await emitEvent({
        name: "message.sent",
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          channel: Provider.tiktok,
        },
      })

      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "sent",
        },
      })

      return
    } catch (err) {
      logger.error({ job, err }, "[outbound] tiktok send failed")
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw err
    }
    } else {
      await prisma.message.update({ where: { id: message.id }, data: { status: "failed" } })
      broadcastRealtime(job.workspaceId, {
        type: "message.sent",
        payload: {
          conversationId: conversation.id,
          messageId: message.id,
          status: "failed",
        },
      })
      throw new Error("unsupported provider")
    }
  } finally {
    await releaseOutboundMessageLock(lock)
  }
}
