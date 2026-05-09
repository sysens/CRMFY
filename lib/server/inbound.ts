import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { createQueue, createWorker } from "./queue"
import { redis } from "./redis"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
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
  firstName?: string // Telegram user'ning ismi
  lastName?: string // Telegram user'ning familiyasi
  username?: string
  avatarUrl?: string // User'ning profile photo URL'i
  phone?: string
  email?: string
  timestamp?: number
}

const inboundQueue = createQueue<InboundMessageJob>(INBOUND_MESSAGE_QUEUE)

export async function enqueueInboundMessage(job: InboundMessageJob) {
  logger.info(
    {
      workspaceId: job.workspaceId,
      provider: job.provider,
      externalChatId: job.externalChatId,
    },
    "Enqueueing inbound message to queue",
  )
  await inboundQueue.add("process-inbound-message", job, {
    maxAttempts: 3,
  })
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

export async function processInboundMessage(job: InboundMessageJob): Promise<void> {
  const { workspaceId, channelAccountId, provider, externalChatId, mediaGroupId, text, mediaUrl, mediaType, contactName, firstName, lastName, username, avatarUrl, timestamp } = job

  // Telegram uchun contactName ni firstName va lastName dan yasash
  const effectiveContactName = contactName || 
    (firstName && lastName ? `${firstName} ${lastName}` : firstName || lastName) ||
    (username ? `@${username}` : undefined) ||
    `${provider.charAt(0).toUpperCase() + provider.slice(1)} ${externalChatId}`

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
    await prisma.$transaction(async (tx: TransactionClient): Promise<void> => {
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
          existingContact = await tx.contact.findFirst({
            where: {
              workspaceId,
              phone: job.phone,
              deletedAt: null,
            },
          })
        }

        if (!existingContact && job.email) {
          existingContact = await tx.contact.findFirst({
            where: {
              workspaceId,
              email: job.email,
              deletedAt: null,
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
              name: effectiveContactName || "Unknown",
              phone: job.phone,
              email: job.email,
              avatarUrl: avatarUrl, // Avatar URL qo'shildi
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
      } else {
        // Agar identity mavjud bo'lsa va yangi user ma'lumotlari kelsa, contact'ni yangilaymiz
        const shouldUpdateContact = (firstName || lastName || avatarUrl)
        
        if (shouldUpdateContact) {
          const contact = await tx.contact.findUnique({
            where: { id: contactId },
            select: { name: true, avatarUrl: true },
          })

          if (contact) {
            const updateData: { name?: string; avatarUrl?: string } = {}

            // Name yangilash (agar contact name raqam yoki "Telegram 123456" formatida bo'lsa)
            if ((firstName || lastName) && effectiveContactName && effectiveContactName !== `${provider.charAt(0).toUpperCase() + provider.slice(1)} ${externalChatId}`) {
              if (
                contact.name && (
                  contact.name.includes(externalChatId) || 
                  contact.name.startsWith('Telegram ') ||
                  contact.name.startsWith('WhatsApp ') ||
                  contact.name === 'Unknown'
                )
              ) {
                updateData.name = effectiveContactName
              }
            }

            // Avatar yangilash (agar contact'da avatar yo'q bo'lsa yoki yangi avatar kelsa)
            if (avatarUrl && !contact.avatarUrl) {
              updateData.avatarUrl = avatarUrl
            }

            // Agar yangilanishi kerak bo'lsa
            if (Object.keys(updateData).length > 0) {
              await tx.contact.update({
                where: { id: contactId },
                data: updateData,
              })
            }
          }
        }
      }

        const messageAt = timestamp ? new Date(timestamp * 1000) : new Date()
        let conversation = await tx.conversation.findUnique({
          where: {
            workspaceId_channelAccountId_externalChatId: {
              workspaceId,
              channelAccountId,
              externalChatId,
            },
          },
        })

        if (!conversation) {
          conversation = await tx.conversation.create({
            data: {
              workspaceId,
              channelAccountId,
              externalChatId,
              contactId,
              lastMessageAt: messageAt,
              unreadCount: 0,
              archivedAt: null,
              deletedAt: null,
            },
          })
        }

        let savedMessage: Awaited<ReturnType<typeof tx.message.create>> | null = null

        try {
          savedMessage = await tx.message.create({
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
              createdAt: messageAt,
            },
          })
        } catch (error) {
          if (
            error instanceof PrismaClientKnownRequestError &&
            error.code === "P2002" &&
            job.externalMessageId
          ) {
            await tx.message.findFirstOrThrow({
              where: {
                workspaceId,
                conversationId: conversation.id,
                externalMessageId: job.externalMessageId,
              },
            })
            return
          }
          throw error
        }

        await tx.conversation.update({
          where: { id: conversation.id },
          data: {
            lastMessageAt: messageAt,
            unreadCount: { increment: 1 },
            contactId,
            channelAccountId,
            archivedAt: null,
            deletedAt: null,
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
    })
  } finally {
    await redis.del(lockKey)
  }
}
