import { randomUUID } from "node:crypto"

import type { Message } from "@prisma/client"

import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { createQueue, createWorker } from "./queue"
import { redis } from "./redis"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { recordTimelineEvent, emitEvent } from "./events"
import { broadcastToWorkspace } from "./realtime"
import { ensureLeadSource } from "./lead-sources"
import { logger } from "./logger"
import { invalidateConversationsCache } from "./cache/workspace-cache"
import { ensureLeadForConversation } from "./services/inbox-lead-bridge"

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

const RELEASE_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"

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

  // Soft-disconnected integrations keep their history but must not receive new traffic.
  const channelAccount = await prisma.channelAccount.findFirst({
    where: { id: channelAccountId, workspaceId },
    select: { status: true },
  })
  if (!channelAccount) {
    logger.warn({ workspaceId, channelAccountId, provider }, "[inbound] channel account not found, dropping message")
    return
  }
  if (channelAccount.status === "disconnected") {
    logger.info({ workspaceId, channelAccountId, provider }, "[inbound] channel account disconnected, dropping message")
    return
  }

  // Use a more granular lock for media groups to allow simultaneous processing
  // while still preventing duplicate conversation creation.
  const lockKey = mediaGroupId
    ? `lock:inbound:${workspaceId}:${provider}:${externalChatId}:${mediaGroupId}:${job.externalMessageId}`
    : `lock:inbound:${workspaceId}:${provider}:${externalChatId}`
  const lockToken = randomUUID()

  const lockAcquired = await redis.set(lockKey, lockToken, { ex: 10, nx: true })

  if (!lockAcquired) {
    throw new Error(`Concurrent processing for chat ${externalChatId}. Retrying...`)
  }

  let committed: { conversationId: string; contactId: string; savedMessage: Message } | null = null

  try {
    committed = await prisma.$transaction(async (tx: TransactionClient) => {
      // Serializes first-contact creation for the same chat across workers and media-group
      // messages (find identity -> create contact -> create identity is check-then-act).
      const advisoryKey = `${workspaceId}|${provider}|${externalChatId}`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${advisoryKey}))`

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

      const messageData = {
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
      }

      let savedMessage: Message | null = null
      if (job.externalMessageId) {
        // ON CONFLICT DO NOTHING: a duplicate delivery must not raise P2002 inside the
        // interactive transaction (Postgres would abort every following statement).
        const inserted = await tx.message.createMany({
          data: [messageData],
          skipDuplicates: true,
        })
        if (inserted.count === 0) {
          logger.debug(
            { workspaceId, conversationId: conversation.id, externalMessageId: job.externalMessageId },
            "[inbound] duplicate message ignored"
          )
          return null
        }
        savedMessage = await tx.message.findFirst({
          where: {
            workspaceId,
            conversationId: conversation.id,
            externalMessageId: job.externalMessageId,
          },
        })
      } else {
        savedMessage = await tx.message.create({ data: messageData })
      }

      if (!savedMessage) {
        throw new Error("inbound_message_not_persisted")
      }

      // Unread counter is bumped only after the message row was actually inserted.
      await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          unreadCount: { increment: 1 },
          contactId,
          channelAccountId,
          archivedAt: null,
          deletedAt: null,
        },
      })

      // Only move lastMessageAt forward (late / out-of-order deliveries must not rewind it).
      await tx.conversation.updateMany({
        where: {
          id: conversation.id,
          OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: messageAt } }],
        },
        data: { lastMessageAt: messageAt },
      })

      return { conversationId: conversation.id, contactId, savedMessage }
    })
  } finally {
    await redis
      .eval(RELEASE_LOCK_SCRIPT, [lockKey], [lockToken])
      .catch((err: unknown) => {
        logger.warn({ err, lockKey }, "[inbound] failed to release chat lock")
      })
  }

  if (!committed) {
    return
  }

  // Side effects run only after the transaction committed, so consumers can read the
  // message. Failures here must not trigger a job retry: the message is already stored.
  const { conversationId, contactId, savedMessage } = committed

  await ensureLeadForConversation({ workspaceId, conversationId, contactId, provider })

  try {
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversationId,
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
  } catch (err) {
    logger.warn({ err, conversationId, messageId: savedMessage.id }, "[inbound] failed to record timeline event")
  }

  try {
    await emitEvent({
      name: "message.received",
      workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversationId,
      payload: {
        conversationId,
        messageId: savedMessage.id,
        channel: provider,
      },
    })
  } catch (err) {
    logger.warn({ err, conversationId, messageId: savedMessage.id }, "[inbound] failed to emit message.received")
  }

  void broadcastToWorkspace(workspaceId, {
    type: "message.received",
    payload: {
      conversationId,
      messageId: savedMessage.id,
      message: savedMessage,
    },
  }).catch((err: unknown) => {
    logger.warn({ err, conversationId }, "[inbound] realtime broadcast failed")
  })

  invalidateConversationsCache(workspaceId).catch(() => {})
}
