import { prisma } from "./db"
import { createQueue, createWorker } from "./queue"
import { redis } from "./redis"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@prisma/client"
import { recordTimelineEvent, emitEvent } from "./events"
import { broadcastToWorkspace } from "./realtime"
import { ensureLeadSource } from "./lead-sources"
import { logger } from "./logger"
import { invalidateConversationsCache } from "./cache/workspace-cache"

export const INBOUND_MESSAGE_QUEUE = "inbound-messages"

export type InboundMessageJob = {
  workspaceId: string
  channelAccountId: string
  provider: Provider
  externalChatId: string
  externalMessageId?: string
  mediaGroupId?: string
  text: string
  mediaUrl?: string
  mediaType?: string
  contactName?: string
  username?: string
  phone?: string
  email?: string
  timestamp?: number
}

const inboundQueue = createQueue<InboundMessageJob>(INBOUND_MESSAGE_QUEUE)

export async function enqueueInboundMessage(job: InboundMessageJob) {
  // Vercel serverless environment da Inngest ishlatamiz
  if (process.env.VERCEL) {
    const { inngest } = await import("./inngest")
    await inngest.send({
      name: "crm/message.inbound",
      data: job,
    })
  } else {
    // Local development da Redis queue ishlatamiz
    await inboundQueue.add("process", job)
  }
}

export function startInboundWorker() {
  logger.info({ queue: INBOUND_MESSAGE_QUEUE }, "Starting inbound worker")
  const worker = createWorker<InboundMessageJob>(INBOUND_MESSAGE_QUEUE, async (data) => {
    try {
      await processInboundMessage(data)
    } catch (err) {
      logger.error({ err }, "Inbound job failed")
      throw err
    }
  })

  return worker
}

export async function processInboundMessage(job: InboundMessageJob) {
  const { workspaceId, channelAccountId, provider, externalChatId, mediaGroupId, text, mediaUrl, mediaType, contactName, username, timestamp } = job

  // Use a more granular lock for media groups to allow simultaneous processing
  // while still preventing duplicate conversation creation.
  const lockKey = mediaGroupId 
    ? `lock:inbound:${workspaceId}:${provider}:${externalChatId}:${mediaGroupId}:${job.externalMessageId}`
    : `lock:inbound:${workspaceId}:${provider}:${externalChatId}`
    
  const lockAcquired = await redis.set(lockKey, "processing", { ex: 10, nx: true })
  
  if (!lockAcquired) {
    throw new Error(`Concurrent processing for chat ${externalChatId}. Retrying...`)
  }

  try {
    return await prisma.$transaction(async (tx) => {
      let existingIdentity = await tx.contactIdentity.findUnique({
        where: {
          workspaceId_provider_externalId: {
            workspaceId,
            provider,
            externalId: externalChatId,
          },
        },
      })

      let contactId = existingIdentity?.contactId
      if (!contactId) {
        // Deduplication logic: Check by phone or email if provided
        let existingContact = null
        if (job.phone) {
          existingContact = await tx.contact.findUnique({
            where: {
              workspaceId_phone: {
                workspaceId,
                phone: job.phone,
              },
            },
          })
        }

        if (!existingContact && job.email) {
          existingContact = await tx.contact.findUnique({
            where: {
              workspaceId_email: {
                workspaceId,
                email: job.email,
              },
            },
          })
        }

        if (existingContact) {
          contactId = existingContact.id
        } else {
          const leadSource = await ensureLeadSource(workspaceId, provider.toLowerCase(), provider.charAt(0).toUpperCase() + provider.slice(1))
          const contact = await tx.contact.create({
            data: {
              workspaceId,
              name: contactName || "Unknown",
              phone: job.phone,
              email: job.email,
              leadSourceId: leadSource.id,
            },
          })
          contactId = contact.id
        }

        existingIdentity = await tx.contactIdentity.create({
          data: {
            workspaceId,
            contactId,
            provider,
            externalId: externalChatId,
            username,
            phone: job.phone,
          },
        })
      }

        const conversation = await tx.conversation.upsert({
          where: {
            workspaceId_externalChatId: {
              workspaceId,
              externalChatId,
            },
          },
          update: {
            lastMessageAt: timestamp ? new Date(timestamp * 1000) : new Date(),
            contactId,
            channelAccountId,
            archivedAt: null,
            deletedAt: null,
          },
          create: {
            workspaceId,
            channelAccountId,
            externalChatId,
            contactId,
            lastMessageAt: timestamp ? new Date(timestamp * 1000) : new Date(),
            unreadCount: 1,
            archivedAt: null,
            deletedAt: null,
          },
        })

        if (job.externalMessageId) {
          const existingMessage = await tx.message.findFirst({
            where: {
              workspaceId,
              conversationId: conversation.id,
              externalMessageId: job.externalMessageId,
            },
          })
          if (existingMessage) return existingMessage
        }

        const savedMessage = await tx.message.create({
        data: {
          workspaceId,
          conversationId: conversation.id,
          direction: Direction.in,
          externalMessageId: job.externalMessageId,
          mediaGroupId,
          text,
          mediaUrl,
          mediaType,
          status: MessageStatus.sent,
          createdAt: timestamp ? new Date(timestamp * 1000) : new Date(),
        },
      })

      // Actions after DB transaction (but still inside transaction for atomicity of timeline/events)
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: `message.received.${provider.toLowerCase()}`,
        payload: {
          messageId: savedMessage.id,
          text: savedMessage.text,
          mediaUrl: savedMessage.mediaUrl,
          mediaType: savedMessage.mediaType,
          chatId: externalChatId,
          mediaGroupId,
        },
      })

      await emitEvent({
        name: "message.received",
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          channel: provider,
        },
      })

broadcastToWorkspace(workspaceId, {
          type: "message.received",
          payload: {
            conversationId: conversation.id,
            messageId: savedMessage.id,
            message: savedMessage,
          },
        })

        invalidateConversationsCache(workspaceId).catch(() => {})

        return savedMessage
    })
  } finally {
    await redis.del(lockKey)
  }
}
