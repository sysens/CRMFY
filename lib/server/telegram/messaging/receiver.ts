/**
 * Telegram Message Receiver
 * 
 * Kiruvchi xabarlarni qabul qilish va database'ga saqlash
 */

import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { Provider, Direction, MessageStatus, TimelineEntityType } from '@/lib/shared/prisma-enums'
import { prisma } from '../../db'
import { logger } from '../../logger'
import { ensureLeadSource } from '../../lead-sources'
import { emitEvent, recordTimelineEvent } from '../../events'
import { broadcastRealtime } from '../../realtime'
import { invalidateConversationsCache } from '../../cache/workspace-cache'
import { trackMessageReceived } from '../../telegram-metrics'
import { telegramMediaQueue } from '../../queue'
import { resetConversationUnreadCountByConversationId } from '../../inbox/read-state'
import { ensureLeadForConversation } from '../../services/inbox-lead-bridge'
import { getReadyPublisher } from '../redis/publisher'
import { withTelegramPrefix } from '../config/channels'
import { LOCK, SLA } from '../config/constants'
import { downloadProfilePhoto } from '../client/profile-photo'
import { resolveTelegramPeerInfo } from '../client/peer-info'
import { resolveTelegramAccountDefaultOwnerUserId } from '../../telegram-accounts'
import { parseTelegramCredentials } from '../types'
import type { IncomingTelegramMessage } from '../types'
import type { TelegramCredentials } from '../types'

type ContactPayload = {
  firstName?: string
  lastName?: string
  username?: string
  phone?: string
  avatarUrl?: string
}

const TELEGRAM_PROFILE_PHOTO_HOT_PATH_TIMEOUT_MS = 3000
const CENTRALIZED_INBOX_ROUTING_MODE = 'centralized'

async function isCentralizedInboxRouting(workspaceId: string): Promise<boolean> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { inboxRoutingMode: true },
  })

  return workspace?.inboxRoutingMode === CENTRALIZED_INBOX_ROUTING_MODE
}

function normalizePhone(value?: string): string | undefined {
  if (!value) return undefined
  const digits = value.replace(/\D/g, '')
  return digits.length > 0 ? digits : undefined
}

function normalizeTelegramText(value?: string | null): string {
  return value?.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US') ?? ''
}

function buildTelegramSelfProfileNames(credentials?: TelegramCredentials | null): Set<string> {
  const values = new Set<string>()
  if (!credentials) return values

  const firstName = credentials.firstName?.trim()
  const lastName = credentials.lastName?.trim()
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim()
  const username = credentials.username?.trim()

  if (firstName) values.add(normalizeTelegramText(firstName))
  if (fullName) values.add(normalizeTelegramText(fullName))
  if (username) {
    values.add(normalizeTelegramText(username))
    values.add(normalizeTelegramText(`@${username}`))
  }

  return values
}

function doesTelegramPayloadLookLikeSelfProfile(
  info: ContactPayload,
  credentials?: TelegramCredentials | null
): boolean {
  if (!credentials) return false

  const selfProfileNames = buildTelegramSelfProfileNames(credentials)
  const payloadFullName = [info.firstName, info.lastName].filter(Boolean).join(' ').trim()
  const normalizedPhone = normalizePhone(info.phone)

  if (info.username) {
    const normalizedUsername = normalizeTelegramText(info.username)
    if (
      selfProfileNames.has(normalizedUsername) ||
      selfProfileNames.has(normalizeTelegramText(`@${info.username}`))
    ) {
      return true
    }
  }

  if (payloadFullName && selfProfileNames.has(normalizeTelegramText(payloadFullName))) {
    return true
  }

  if (info.firstName && !info.lastName && selfProfileNames.has(normalizeTelegramText(info.firstName))) {
    return true
  }

  return Boolean(
    normalizePhone(credentials.phone) &&
      normalizedPhone &&
      normalizePhone(credentials.phone) === normalizedPhone
  )
}

/**
 * Handle Incoming Telegram Message
 * 
 * Mikroservisdagi kelgan xabarni database'ga saqlaydi
 * 
 * @param data - Incoming message data
 */
export async function handleIncomingTelegramMessage(
  data: IncomingTelegramMessage
): Promise<void> {
  const {
    channelAccountId,
    workspaceId,
    chatId,
    messageId,
    text,
    fromId,
    firstName,
    lastName,
    username,
    phone,
    avatarUrl,
    timestamp,
    realtimeSourceTs,
    isHistory,
    media,
    mediaInfo,
    groupedId,
    isOutgoing: payloadIsOutgoing,
    callType,
    callDurationSeconds,
  } = data
  const processingStartedAt = Date.now()

  logger.info(
    {
      chatId,
      messageId,
      text: text?.substring(0, 50),
      fromId,
      firstName,
      lastName,
      username,
      phone,
      avatarUrl: avatarUrl ? 'mavjud' : 'yo\'q',
    },
    'Telegram xabar qabul qilindi'
  )

  // Acquire distributed lock to prevent duplicate processing
  const lockKey = withTelegramPrefix(
    `lock:telegram:message:${workspaceId}:${channelAccountId}:${chatId}:${messageId}`
  )
  let pub: Awaited<ReturnType<typeof getReadyPublisher>> | null = null
  let lockAcquired = false
  let lockChecked = false

  try {
    pub = await getReadyPublisher()
  } catch (error) {
    logger.warn({ err: error, messageId, channelAccountId }, 'Telegram message lock skipped because Redis publisher is not ready')
  }

  if (pub) {
    try {
      const result = await pub.set(lockKey, 'processing', 'EX', LOCK.MESSAGE_PROCESSING_TTL, 'NX')
      lockChecked = true
      lockAcquired = !!result
    } catch (error) {
      logger.warn({ err: error, messageId, channelAccountId }, 'Telegram message lock failed; processing without distributed lock')
    }

    if (lockChecked && !lockAcquired) {
      logger.debug({ messageId }, 'Message already being processed, skipping')
      return
    }
  }

  try {
    // Get channel account
    const account = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      select: {
        id: true,
        workspaceId: true,
        userId: true,
        status: true,
        credentials: true,
        members: {
          orderBy: {
            createdAt: 'asc',
          },
          select: {
            userId: true,
          },
          take: 2,
        },
        telegramSession: {
          select: {
            connectedUserId: true,
            connectedUsername: true,
            connectedFirstName: true,
            phone: true,
            phoneNormalized: true,
          },
        },
      },
    })

    if (!account) {
      logger.warn({ channelAccountId }, 'Channel account not found for telegram message')
      return
    }
    if (account.status === 'disconnected') {
      logger.info({ channelAccountId }, 'Ignoring telegram message for disconnected channel account')
      return
    }
    if (account.workspaceId !== workspaceId) {
      logger.warn(
        { channelAccountId, payloadWorkspaceId: workspaceId },
        'Telegram message workspace does not match channel account; ignoring'
      )
      return
    }
    const accountUserId = resolveTelegramAccountDefaultOwnerUserId(account)
    const isCentralizedRouting = await isCentralizedInboxRouting(workspaceId)

    // Parse credentials safely
    const storedCredentials = parseTelegramCredentials(account.credentials)
    const credentials: TelegramCredentials = {
      id: storedCredentials?.id ?? account.telegramSession?.connectedUserId ?? undefined,
      username: storedCredentials?.username ?? account.telegramSession?.connectedUsername ?? undefined,
      firstName: storedCredentials?.firstName ?? account.telegramSession?.connectedFirstName ?? undefined,
      lastName: storedCredentials?.lastName,
      phone:
        storedCredentials?.phone ??
        account.telegramSession?.phoneNormalized ??
        account.telegramSession?.phone ??
        undefined,
    }
    const myUserId = credentials?.id ? String(credentials.id) : undefined
    const fromIdStr = fromId != null ? String(fromId) : undefined
    const isOutgoing =
      typeof payloadIsOutgoing === 'boolean'
        ? payloadIsOutgoing
        : Boolean(fromIdStr && myUserId && fromIdStr === myUserId)

    // Outgoing xabarlarda ba'zi hollarda payload sender (o'zimiz) ma'lumotlari bilan kelib qolishi mumkin.
    // Bu holatda contact noto'g'ri ravishda o'z akkauntimiz bo'lib ketmasligi uchun payloadni tozalaymiz.
    const likelySelfProfilePayload =
      isOutgoing &&
      Boolean(myUserId && chatId !== myUserId) &&
      doesTelegramPayloadLookLikeSelfProfile(
        { firstName, lastName, username, phone, avatarUrl },
        credentials
      )

    const outgoingContactPayload: ContactPayload = likelySelfProfilePayload
      ? {
          firstName: undefined,
          lastName: undefined,
          username: undefined,
          phone: undefined,
          avatarUrl: undefined,
        }
      : {
          firstName,
          lastName,
          username,
          phone,
          avatarUrl,
        }

    // Chiquvchi xabar (ulangan akkaunt o'zi yuborgan) – kontakt = suhbatdoshi (peer), direction 'out'
    if (isOutgoing) {
      if (likelySelfProfilePayload) {
        logger.warn(
          { chatId, fromId: fromIdStr, myUserId },
          'Outgoing payload contained self profile data; sanitized before contact upsert'
        )
      }
      const messageAt = new Date(timestamp)
      const outboundText = (text ?? '').trim()
      const outboundMediaType = mediaInfo?.isVideoNote
        ? 'video_note'
        : (mediaInfo?.mimeType ?? undefined)
      const externalId = String(messageId)
      let existing = await prisma.conversation.findUnique({
        where: {
          workspaceId_channelAccountId_externalChatId: {
            workspaceId,
            channelAccountId,
            externalChatId: chatId,
          },
        },
        select: { id: true, contactId: true },
      })
      // Birinchi xabar sizdan bo'lsa – conversation yo'q; peer (suhbatdoshi) uchun kontakt va conversation yaratamiz
      if (!existing) {
        const contactId = await getOrCreateContact(
          workspaceId,
          channelAccountId,
          chatId,
          outgoingContactPayload,
          isHistory,
          isCentralizedRouting ? undefined : accountUserId,
          credentials
        )

        // Outbound xabar uchun gramJS entity hali keshda bo'lmasligi mumkin
        // (brand-new bulk outreach holatida). Kontakt placeholder nom bilan
        // yaratiladi va background'da haqiqiy ism resolve qilinishga harakat qilinadi.
        if (likelySelfProfilePayload) {
          schedulePeerProfileBackfill({
            workspaceId,
            channelAccountId,
            chatId,
            contactId,
            credentials,
          })
        }
        const existingByContact = await prisma.conversation.findFirst({
          where: {
            workspaceId,
            channelAccountId,
            contactId,
            deletedAt: null,
          },
          orderBy: { lastMessageAt: 'desc' },
          select: { id: true, contactId: true },
        })

        if (existingByContact) {
          try {
            existing = await prisma.conversation.update({
              where: { id: existingByContact.id },
              data: {
                externalChatId: chatId,
                lastMessageAt: messageAt,
                archivedAt: null,
                blockedAt: null,
                deletedAt: null,
              },
              select: { id: true, contactId: true },
            })
          } catch (error) {
            existing = await prisma.conversation.update({
              where: { id: existingByContact.id },
              data: {
                lastMessageAt: messageAt,
                archivedAt: null,
                blockedAt: null,
                deletedAt: null,
              },
              select: { id: true, contactId: true },
            })
            logger.warn(
              { err: error, chatId, conversationId: existingByContact.id },
              'Could not normalize outgoing externalChatId; used existing conversation by contact'
            )
          }
        } else {
          existing = await prisma.conversation.upsert({
            where: {
              workspaceId_channelAccountId_externalChatId: {
                workspaceId,
                channelAccountId,
                externalChatId: chatId,
              },
            },
            update: {
              contactId,
              channelAccountId,
              lastMessageAt: messageAt,
              archivedAt: null,
              blockedAt: null,
              deletedAt: null,
            },
            create: {
              workspaceId,
              channelAccountId,
              assignedUserId: isCentralizedRouting ? undefined : accountUserId,
              externalChatId: chatId,
              contactId,
              lastMessageAt: messageAt,
              unreadCount: 0,
            },
            select: { id: true, contactId: true },
          })
        }
      }

      const existingOutgoingByExternal = await prisma.message.findFirst({
        where: {
          workspaceId,
          conversationId: existing.id,
          direction: Direction.out,
          externalMessageId: externalId,
          deletedAt: null,
        },
        select: { id: true },
      })

      if (existingOutgoingByExternal) {
        await prisma.conversation.update({
          where: { id: existing.id },
          data: { lastMessageAt: messageAt },
        })
        await resetConversationUnreadCountByConversationId({
          workspaceId,
          conversationId: existing.id,
          source: 'telegram_outgoing_activity',
        })
        void invalidateConversationsCache(workspaceId)
        return
      }

      const recentWindowStart = new Date(messageAt.getTime() - 2 * 60 * 1000)
      // messageAt is Telegram's message.date (second precision, provider clock); the CRM row was
      // created with ms precision on our clock, so allow it to be slightly "after" messageAt
      // (second truncation + clock skew).
      const recentWindowEnd = new Date(messageAt.getTime() + 60 * 1000)
      const recentOutgoing = await prisma.message.findFirst({
        where: {
          workspaceId,
          conversationId: existing.id,
          direction: Direction.out,
          externalMessageId: null,
          deletedAt: null,
          createdAt: { gte: recentWindowStart, lte: recentWindowEnd },
          text: outboundText,
          mediaType: outboundMediaType ?? null,
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })

      if (recentOutgoing) {
        await prisma.message.update({
          where: { id: recentOutgoing.id },
          data: {
            externalMessageId: externalId,
            status: MessageStatus.sent,
          },
        })
        await prisma.conversation.update({
          where: { id: existing.id },
          data: { lastMessageAt: messageAt },
        })
        await resetConversationUnreadCountByConversationId({
          workspaceId,
          conversationId: existing.id,
          source: 'telegram_outgoing_activity',
        })
        void invalidateConversationsCache(workspaceId)
        return
      }

      const saved = await prisma.message.create({
        data: {
          workspaceId,
          conversationId: existing.id,
          direction: Direction.out,
          externalMessageId: externalId,
          text: outboundText,
          mediaUrl: media && mediaInfo ? `tg://${channelAccountId}/${mediaInfo.fileId}` : undefined,
          mediaType: outboundMediaType,
          mediaGroupId: groupedId,
          status: MessageStatus.sent,
          createdAt: messageAt,
          callType: callType ?? undefined,
          callDurationSeconds: callDurationSeconds ?? undefined,
        },
      }).catch((error: unknown) => {
        if (
          error instanceof PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          return null
        }
        throw error
      })
      if (saved && !isHistory) {
        await prisma.conversation.update({
          where: { id: existing.id },
          data: { lastMessageAt: messageAt },
        })
        await resetConversationUnreadCountByConversationId({
          workspaceId,
          conversationId: existing.id,
          source: 'telegram_outgoing_activity',
        })
        void invalidateConversationsCache(workspaceId)
        void broadcastRealtime(workspaceId, {
          type: 'message.received',
          payload: {
            conversationId: existing.id,
            messageId: saved.id,
            message: saved,
            sourceTs: realtimeSourceTs,
          },
        }).catch((err: unknown) => {
          logger.warn({ err, workspaceId, conversationId: existing.id }, 'Failed to broadcast message.received')
        })
      }
      return
    }

    // Kiruvchi xabar – contact = yuboruvchi (Nazokat), direction 'in'
    logger.debug(
      {
        chatId,
        firstName,
        lastName,
        username,
        phone,
        avatarUrl: avatarUrl ? 'mavjud' : 'yo\'q',
      },
      'Telegram contact yaratish yoki yangilash boshlandi'
    )

    const contactId = await getOrCreateContact(
      workspaceId,
      channelAccountId,
      chatId,
      {
        firstName,
        lastName,
        username,
        phone,
        avatarUrl,
      },
      isHistory,
      isCentralizedRouting ? undefined : accountUserId,
      credentials
    )

    const messageAt = new Date(timestamp)
    const slaBreachAt = new Date(Date.now() + SLA.BREACH_THRESHOLD)

    let conversation = await prisma.conversation.findUnique({
      where: {
        workspaceId_channelAccountId_externalChatId: {
          workspaceId,
          channelAccountId,
          externalChatId: chatId,
        },
      },
      select: { id: true },
    })

    if (!conversation) {
      const existingByContact = await prisma.conversation.findFirst({
        where: {
          workspaceId,
          channelAccountId,
          contactId,
          deletedAt: null,
        },
        orderBy: { lastMessageAt: 'desc' },
        select: { id: true },
      })

      if (existingByContact) {
        try {
          conversation = await prisma.conversation.update({
            where: { id: existingByContact.id },
            data: {
              externalChatId: chatId,
              lastMessageAt: messageAt,
              contactId,
              channelAccountId,
              archivedAt: null,
              deletedAt: null,
              slaBreachAt: isHistory ? undefined : slaBreachAt,
              slaStatus: isHistory ? undefined : 'ok',
            },
            select: { id: true },
          })
        } catch (error) {
          // externalChatId allaqachon boshqa suhbatda bo'lsa, conversation'ni baribir ishlatamiz
          conversation = await prisma.conversation.update({
            where: { id: existingByContact.id },
            data: {
              lastMessageAt: messageAt,
              contactId,
              channelAccountId,
              archivedAt: null,
              deletedAt: null,
              slaBreachAt: isHistory ? undefined : slaBreachAt,
              slaStatus: isHistory ? undefined : 'ok',
            },
            select: { id: true },
          })
          logger.warn(
            { err: error, chatId, conversationId: existingByContact.id },
            'Could not normalize externalChatId; used existing conversation by contact'
          )
        }
      } else {
        conversation = await prisma.conversation.upsert({
          where: {
            workspaceId_channelAccountId_externalChatId: {
              workspaceId,
              channelAccountId,
              externalChatId: chatId,
            },
          },
          update: {
            contactId,
            channelAccountId,
            lastMessageAt: messageAt,
            archivedAt: null,
            deletedAt: null,
            slaBreachAt: isHistory ? undefined : slaBreachAt,
            slaStatus: isHistory ? undefined : 'ok',
          },
          create: {
            workspaceId,
            channelAccountId,
            assignedUserId: isCentralizedRouting ? undefined : accountUserId,
            externalChatId: chatId,
            contactId,
            lastMessageAt: messageAt,
            unreadCount: 0,
            slaBreachAt,
            slaStatus: 'ok',
          },
          select: { id: true },
        })
      }
    } else {
      conversation = await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          contactId,
          channelAccountId,
          archivedAt: null,
          deletedAt: null,
          slaBreachAt: isHistory ? undefined : slaBreachAt,
          slaStatus: isHistory ? undefined : 'ok',
        },
        select: { id: true },
      })
    }

    if (!conversation) {
      logger.warn({ chatId, channelAccountId }, 'Telegram conversation mapping failed')
      return
    }

    logger.debug(
      { chatId, conversationId: conversation.id, contactId, channelAccountId },
      'Telegram message mapped to conversation'
    )
    const conversationId = conversation.id

    const ensureListUpdate = () => {
      if (isHistory) return
      void invalidateConversationsCache(workspaceId)
      void broadcastRealtime(workspaceId, {
        type: 'message.received',
        payload: {
          conversationId,
          sourceTs: realtimeSourceTs,
        },
      }).catch((err: unknown) => {
        logger.warn({ err, workspaceId, conversationId }, 'Failed to broadcast message.received (ensureListUpdate)')
      })
    }

    // Save message
    let savedMessage: Awaited<ReturnType<typeof prisma.message.create>> | null = null
    try {
      savedMessage = await prisma.message
        .create({
          data: {
            workspaceId,
            conversationId,
            direction: Direction.in,
            externalMessageId: String(messageId),
            text: text || '',
            // Dastlab Telegram file reference (tg://...) bilan saqlaymiz,
            // keyinchalik media worker R2 ga yuklab, mediaUrl ni yangilaydi.
            mediaUrl: media && mediaInfo ? `tg://${channelAccountId}/${mediaInfo.fileId}` : undefined,
            mediaType: mediaInfo?.isVideoNote ? 'video_note' : (mediaInfo?.mimeType ?? undefined),
            mediaGroupId: groupedId, // Media album uchun
            status: MessageStatus.sent,
            createdAt: messageAt,
            callType: callType ?? undefined,
            callDurationSeconds: callDurationSeconds ?? undefined,
          },
        })
        .catch((error: unknown) => {
          if (
            error instanceof PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            logger.debug({ messageId }, 'Message already exists (caught by unique constraint)')
            return null
          }
          throw error
        })
    } catch (err) {
      logger.error({ err, messageId, chatId, conversationId: conversation.id }, 'Message create failed; ensuring conversation appears in list')
      ensureListUpdate()
      throw err
    }

    if (!savedMessage) {
      if (!isHistory) ensureListUpdate()
      return
    }

    conversation = await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: messageAt,
        ...(isHistory ? {} : { unreadCount: { increment: 1 } }),
        contactId,
        channelAccountId,
        archivedAt: null,
        deletedAt: null,
        slaBreachAt: isHistory ? undefined : slaBreachAt,
        slaStatus: isHistory ? undefined : 'ok',
      },
      select: { id: true },
    })

    // Media bo'lsa, uni darhol fon rejimida R2 ga yuklash uchun navbatga qo'shamiz.
    if (media && mediaInfo) {
      try {
        await telegramMediaQueue.add("process-media", {
          channelAccountId,
          workspaceId,
        conversationId,
          messageId: savedMessage.id,
          fileId: mediaInfo.fileId,
          fileName: mediaInfo.fileName || `${workspaceId}/telegram/${mediaInfo.fileId}`,
          mediaType: mediaInfo.mimeType || (mediaInfo.isVideoNote ? "video_note" : "application/octet-stream"),
          ...(typeof mediaInfo.fileSize === "number" ? { fileSize: mediaInfo.fileSize } : {}),
        })
      } catch (error) {
        logger.error({ err: error, messageId: savedMessage.id, workspaceId }, "Failed to enqueue telegram media download")
      }
    }

    if (!isHistory) {
      await ensureLeadForConversation({
        workspaceId,
        conversationId,
        contactId,
        provider: Provider.telegram,
        providerLabel: 'Telegram',
      })
    }

    // Track metrics
    trackMessageReceived(workspaceId)

    // Record timeline and emit events (only for non-history messages)
    if (!isHistory) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversationId,
        type: 'message.received.telegram',
        payload: {
          messageId: savedMessage.id,
          externalMessageId: savedMessage.externalMessageId,
          text: savedMessage.text,
          chatId,
        },
      })

      await emitEvent({
        name: 'message.received',
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId,
          messageId: savedMessage.id,
          channel: Provider.telegram,
        },
      })

      await broadcastRealtime(workspaceId, {
        type: 'message.received',
        payload: {
          conversationId,
          messageId: savedMessage.id,
          message: savedMessage,
          sourceTs: realtimeSourceTs,
        },
      })
      void invalidateConversationsCache(workspaceId)
    }

    logger.info(
      {
        messageId: savedMessage.id,
        chatId,
        isHistory,
        processingLatencyMs: Date.now() - processingStartedAt,
        sourceToProcessMs:
          typeof realtimeSourceTs === 'number'
            ? Date.now() - realtimeSourceTs
            : undefined,
      },
      'Telegram message saved from service'
    )
  } finally {
    // Release lock
    if (pub && lockAcquired) {
      await pub.del(lockKey).catch(() => {})
    }
  }
}

/**
 * Get or Create Contact
 * 
 * Contact'ni topadi yoki yangi yaratadi
 * 
 * @param workspaceId - Workspace ID
 * @param chatId - Chat ID
 * @param isHistory - History message yoki yo'q
 * @returns Contact ID
 */
type TelegramContactInfo = {
  firstName?: string
  lastName?: string
  username?: string
  phone?: string
  avatarUrl?: string
}

type TelegramContactIdentityCreateData = {
  workspaceId: string
  contactId: string
  provider: Provider
  externalId: string
  username?: string
  phone?: string
  firstName?: string
  lastName?: string
}

type TelegramContactReference = {
  id: string
}

function buildTelegramContactName(
  chatId: string,
  info: TelegramContactInfo
): string {
  const fullName =
    info.firstName && info.lastName
      ? `${info.firstName} ${info.lastName}`
      : info.firstName || info.lastName
  if (fullName) return fullName
  if (info.username) return `@${info.username}`
  return `Telegram ${chatId}`
}

function sanitizeAvatarUrl(value?: string | null): string | undefined {
  if (!value || typeof value !== 'string') return undefined
  const normalized = value.trim()
  if (!normalized) return undefined
  if (normalized.startsWith('[Avatar xato]')) return undefined
  if (normalized.startsWith('tg://')) return normalized

  try {
    const parsed = new URL(normalized)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return normalized
    }
  } catch {
    return undefined
  }

  return undefined
}

function sanitizeTelegramContactInfoForPeer(
  chatId: string,
  info: TelegramContactInfo,
  credentials?: TelegramCredentials | null
): TelegramContactInfo {
  const selfUserId = credentials?.id ? String(credentials.id) : undefined
  if (!selfUserId || chatId === selfUserId) return info
  if (!doesTelegramPayloadLookLikeSelfProfile(info, credentials)) return info

  logger.warn(
    { chatId, selfUserId },
    'Telegram contact payload matched connected account; ignored profile fields for peer contact'
  )
  return {
    firstName: undefined,
    lastName: undefined,
    username: undefined,
    phone: undefined,
    avatarUrl: undefined,
  }
}

async function findReusableTelegramContactId(
  workspaceId: string,
  chatId: string,
  phone?: string
): Promise<string | null> {
  const identityByExternalId = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.telegram,
        externalId: chatId,
      },
    },
    select: { contactId: true },
  })
  if (identityByExternalId?.contactId) return identityByExternalId.contactId

  if (!phone) return null

  const identityByPhone = await prisma.contactIdentity.findFirst({
    where: { workspaceId, provider: Provider.telegram, phone },
    select: { contactId: true },
  })
  if (identityByPhone?.contactId) return identityByPhone.contactId

  const contactByPhone = await prisma.contact.findFirst({
    where: { workspaceId, phone },
    select: { id: true },
  })

  return contactByPhone?.id ?? null
}

async function createTelegramIdentityForContact(
  workspaceId: string,
  contactId: string,
  chatId: string,
  info: TelegramContactInfo
): Promise<string> {
  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.telegram,
        externalId: chatId,
      },
    },
    select: { contactId: true },
  })
  if (existingIdentity?.contactId) return existingIdentity.contactId

  const phoneIdentity = info.phone
    ? await prisma.contactIdentity.findFirst({
        where: { workspaceId, provider: Provider.telegram, phone: info.phone },
        select: { id: true },
      })
    : null

  const createData: TelegramContactIdentityCreateData = {
    workspaceId,
    contactId,
    provider: Provider.telegram,
    externalId: chatId,
    username: info.username,
    phone: phoneIdentity ? undefined : info.phone,
    firstName: info.firstName,
    lastName: info.lastName,
  }

  try {
    const identity = await prisma.contactIdentity.create({
      data: createData,
      select: { contactId: true },
    })
    return identity.contactId
  } catch (error) {
    if (!(error instanceof PrismaClientKnownRequestError) || error.code !== 'P2002') {
      throw error
    }

    const concurrentIdentity = await prisma.contactIdentity.findUnique({
      where: {
        workspaceId_provider_externalId: {
          workspaceId,
          provider: Provider.telegram,
          externalId: chatId,
        },
      },
      select: { contactId: true },
    })
    if (concurrentIdentity?.contactId) return concurrentIdentity.contactId

    if (!createData.phone) throw error

    try {
      const identityWithoutPhone = await prisma.contactIdentity.create({
        data: {
          ...createData,
          phone: undefined,
        },
        select: { contactId: true },
      })
      return identityWithoutPhone.contactId
    } catch (retryError) {
      if (!(retryError instanceof PrismaClientKnownRequestError) || retryError.code !== 'P2002') {
        throw retryError
      }

      const retriedConcurrentIdentity = await prisma.contactIdentity.findUnique({
        where: {
          workspaceId_provider_externalId: {
            workspaceId,
            provider: Provider.telegram,
            externalId: chatId,
          },
        },
        select: { contactId: true },
      })
      if (retriedConcurrentIdentity?.contactId) return retriedConcurrentIdentity.contactId

      throw retryError
    }
  }
}

/**
 * Outbound xabar uchun yangi yaratilgan kontakt nomini fonda (background)
 * yangilash. Yo'l: telegram-service'dan peer entity'sini bir necha bor
 * resolve qilishga harakat qilamiz. gramJS keshi yangi yuborilgan xabardan
 * keyin to'lib qolishi mumkin, shu sababli kichik kechikish bilan retry.
 *
 * "Fire-and-forget" — response yo'lini bloklamaydi; xato bo'lsa log yoziladi.
 */
const PEER_BACKFILL_RETRY_DELAYS_MS = [1500, 5000, 30000]

function schedulePeerProfileBackfill(input: {
  workspaceId: string
  channelAccountId: string
  chatId: string
  contactId: string
  credentials?: TelegramCredentials | null
}): void {
  void (async () => {
    for (const delayMs of PEER_BACKFILL_RETRY_DELAYS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
      try {
        const applied = await tryBackfillPeerProfile(input)
        if (applied) return
      } catch (error) {
        logger.debug(
          { err: error, contactId: input.contactId, chatId: input.chatId },
          '[peer-backfill] attempt failed; will retry'
        )
      }
    }
    logger.debug(
      { contactId: input.contactId, chatId: input.chatId },
      '[peer-backfill] gave up after retries; contact keeps Telegram <id> placeholder'
    )
  })().catch((error) => {
    logger.warn(
      { err: error, contactId: input.contactId, chatId: input.chatId },
      '[peer-backfill] unexpected error'
    )
  })
}

async function tryBackfillPeerProfile(input: {
  workspaceId: string
  channelAccountId: string
  chatId: string
  contactId: string
  credentials?: TelegramCredentials | null
}): Promise<boolean> {
  // Agar kontakt allaqachon javob orqali yangilangan bo'lsa, ish qilmaymiz.
  const contact = await prisma.contact.findUnique({
    where: { id: input.contactId },
    select: { name: true, avatarUrl: true },
  })
  if (!contact) return true

  const placeholderName =
    !contact.name ||
    contact.name.trim() === '' ||
    contact.name === 'Unknown' ||
    contact.name.startsWith('Telegram ') ||
    contact.name.includes(input.chatId)
  if (!placeholderName && contact.avatarUrl) {
    return true
  }

  const peer = await resolveTelegramPeerInfo(input.channelAccountId, input.chatId)
  if (!peer) return false

  const peerInfo: TelegramContactInfo = {
    firstName: peer.firstName ?? undefined,
    lastName: peer.lastName ?? undefined,
    username: peer.username ?? undefined,
    phone: peer.phone ?? undefined,
  }
  const sanitizedPeerInfo = sanitizeTelegramContactInfoForPeer(
    input.chatId,
    peerInfo,
    input.credentials ?? null
  )

  const resolvedName = buildTelegramContactName(input.chatId, sanitizedPeerInfo)
  if (resolvedName === `Telegram ${input.chatId}`) {
    // Peer ham bo'sh, hech qanday ma'lumot olinmadi
    return false
  }

  const updateData: { name?: string; phone?: string } = {}
  if (placeholderName && resolvedName) {
    updateData.name = resolvedName
  }
  if (sanitizedPeerInfo.phone) {
    updateData.phone = sanitizedPeerInfo.phone
  }

  if (Object.keys(updateData).length > 0) {
    await prisma.contact.update({
      where: { id: input.contactId },
      data: updateData,
    })
    logger.info(
      { contactId: input.contactId, chatId: input.chatId, newName: updateData.name },
      '[peer-backfill] Outbound contact name backfilled from Telegram peer info'
    )
  }

  // Identity ham yangilanadi (username/firstName/lastName)
  const identity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId: input.workspaceId,
        provider: Provider.telegram,
        externalId: input.chatId,
      },
    },
    select: { id: true, username: true, firstName: true, lastName: true },
  })
  if (identity) {
    const identityUpdate: { username?: string | null; firstName?: string | null; lastName?: string | null } = {}
    if (sanitizedPeerInfo.username && identity.username !== sanitizedPeerInfo.username) {
      identityUpdate.username = sanitizedPeerInfo.username
    }
    if (sanitizedPeerInfo.firstName && identity.firstName !== sanitizedPeerInfo.firstName) {
      identityUpdate.firstName = sanitizedPeerInfo.firstName
    }
    if (sanitizedPeerInfo.lastName && identity.lastName !== sanitizedPeerInfo.lastName) {
      identityUpdate.lastName = sanitizedPeerInfo.lastName
    }
    if (Object.keys(identityUpdate).length > 0) {
      await prisma.contactIdentity.update({
        where: { id: identity.id },
        data: identityUpdate,
      })
    }
  }

  return true
}

async function resolveTelegramAvatarUrl(
  channelAccountId: string,
  workspaceId: string,
  chatId: string,
  info: TelegramContactInfo,
  isHistory?: boolean
): Promise<string | undefined> {
  const payloadAvatarUrl = sanitizeAvatarUrl(info.avatarUrl)
  if (payloadAvatarUrl) return payloadAvatarUrl
  if (isHistory) return undefined

  try {
    const profilePhoto = await downloadProfilePhoto(channelAccountId, workspaceId, chatId, {
      timeoutMs: TELEGRAM_PROFILE_PHOTO_HOT_PATH_TIMEOUT_MS,
      logTimeoutAsWarn: false,
    })
    return sanitizeAvatarUrl(profilePhoto.url)
  } catch (error) {
    logger.debug(
      { err: error, channelAccountId, chatId },
      'Failed to resolve Telegram avatar URL'
    )
    return undefined
  }
}

async function getOrCreateContact(
  workspaceId: string,
  channelAccountId: string,
  chatId: string,
  info: TelegramContactInfo,
  isHistory?: boolean,
  ownerId?: string,
  credentials?: TelegramCredentials | null
): Promise<string> {
  const safeInfo = sanitizeTelegramContactInfoForPeer(chatId, info, credentials)
  const isCentralizedRouting = await isCentralizedInboxRouting(workspaceId)

  // Check if contact identity exists
  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.telegram,
        externalId: chatId,
      },
    },
  })

  if (existingIdentity?.contactId) {
    const contact = await prisma.contact.findUnique({
      where: { id: existingIdentity.contactId },
      select: { name: true, avatarUrl: true, phone: true },
    })

    logger.debug(
      {
        contactId: existingIdentity.contactId,
        currentName: contact?.name,
        currentAvatar: contact?.avatarUrl ? 'mavjud' : 'yo\'q',
      },
      'Mavjud Telegram contact topildi'
    )

    const nextName = buildTelegramContactName(chatId, safeInfo)
    const updateData: { name?: string; avatarUrl?: string | null; phone?: string } = {}
    const currentName = contact?.name?.trim()
    const shouldReplaceSelfProfileName = Boolean(
      currentName &&
        doesTelegramPayloadLookLikeSelfProfile(
          { firstName: currentName },
          credentials
        ) &&
        normalizeTelegramText(nextName) !== normalizeTelegramText(currentName)
    )

    if (contact?.name) {
      const shouldReplaceName =
        contact.name.includes(chatId) ||
        contact.name.startsWith('Telegram ') ||
        contact.name === 'Unknown' ||
        shouldReplaceSelfProfileName
      if (shouldReplaceName && nextName !== contact.name) {
        updateData.name = nextName
        logger.debug({ old: contact.name, new: nextName }, 'Telegram contact name yangilanadi')
      }
    } else if (contact && nextName) {
      updateData.name = nextName
      logger.debug({ nextName }, 'Telegram contact name o‘rnatiladi')
    }

    const payloadAvatarUrl = sanitizeAvatarUrl(safeInfo.avatarUrl)
    if (
      contact &&
      (payloadAvatarUrl || !contact.avatarUrl || shouldReplaceSelfProfileName)
    ) {
      const resolvedAvatarUrl = await resolveTelegramAvatarUrl(
        channelAccountId,
        workspaceId,
        chatId,
        safeInfo,
        isHistory
      )
      if (resolvedAvatarUrl && resolvedAvatarUrl !== contact.avatarUrl) {
        updateData.avatarUrl = resolvedAvatarUrl
        logger.debug({ resolvedAvatarUrl }, 'Telegram avatar yangilanadi')
      } else if (shouldReplaceSelfProfileName && contact.avatarUrl) {
        updateData.avatarUrl = null
        logger.debug({ contactId: existingIdentity.contactId }, 'Telegram self-profile avatar tozalanadi')
      }
    }

    if (safeInfo.phone && contact && !contact.phone) {
      const phoneOwner = await prisma.contact.findFirst({
        where: { workspaceId, phone: safeInfo.phone },
        select: { id: true },
      })
      if (!phoneOwner || phoneOwner.id === existingIdentity.contactId) {
        updateData.phone = safeInfo.phone
      }
    }

    if (Object.keys(updateData).length > 0) {
      logger.debug({ updateData }, 'Telegram contact yangilanmoqda')
      await prisma.contact.update({
        where: { id: existingIdentity.contactId },
        data: updateData,
      })
      logger.debug({ contactId: existingIdentity.contactId }, 'Telegram contact yangilandi')
    } else {
      logger.debug({ contactId: existingIdentity.contactId }, 'Telegram contactni yangilash shart emas')
    }

    const identityUpdate: { username?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null } = {}
    const existingFirst = (existingIdentity as { firstName?: string | null }).firstName
    const existingLast = (existingIdentity as { lastName?: string | null }).lastName
    const selfPayloadIgnored = safeInfo !== info
    const existingIdentityLooksSelf =
      selfPayloadIgnored &&
      doesTelegramPayloadLookLikeSelfProfile(
        {
          firstName: existingFirst ?? undefined,
          lastName: existingLast ?? undefined,
          username: existingIdentity.username ?? undefined,
          phone: existingIdentity.phone ?? undefined,
        },
        credentials
      )

    if (existingIdentityLooksSelf) {
      if (existingIdentity.username) identityUpdate.username = null
      if (existingIdentity.phone) identityUpdate.phone = null
      if (existingFirst) identityUpdate.firstName = null
      if (existingLast) identityUpdate.lastName = null
    } else {
      if (safeInfo.username && (!existingIdentity.username || existingIdentity.username !== safeInfo.username)) {
        identityUpdate.username = safeInfo.username
      }
      if (safeInfo.firstName && existingFirst !== safeInfo.firstName) {
        identityUpdate.firstName = safeInfo.firstName
      }
      if (safeInfo.lastName && existingLast !== safeInfo.lastName) {
        identityUpdate.lastName = safeInfo.lastName
      }
      if (safeInfo.phone && (!existingIdentity.phone || existingIdentity.phone !== safeInfo.phone)) {
        const phoneIdentity = await prisma.contactIdentity.findFirst({
          where: {
            workspaceId,
            provider: Provider.telegram,
            phone: safeInfo.phone,
            NOT: { id: existingIdentity.id },
          },
          select: { id: true },
        })
        if (!phoneIdentity) {
          identityUpdate.phone = safeInfo.phone
        }
      }
    }
    if (Object.keys(identityUpdate).length > 0) {
      await prisma.contactIdentity.update({
        where: { id: existingIdentity.id },
        data: identityUpdate,
      })
    }

    return existingIdentity.contactId
  }

  // Create new contact
  const leadSource = await ensureLeadSource(workspaceId, 'telegram', 'Telegram')

  const contactName = buildTelegramContactName(chatId, safeInfo)
  const resolvedAvatarUrl = await resolveTelegramAvatarUrl(
    channelAccountId,
    workspaceId,
    chatId,
    safeInfo,
    isHistory
  )
  
  logger.debug(
    {
      chatId,
      name: contactName,
      firstName: safeInfo.firstName,
      lastName: safeInfo.lastName,
      username: safeInfo.username,
      phone: safeInfo.phone,
      avatarUrl: resolvedAvatarUrl ? 'mavjud' : 'yo\'q',
    },
    'Yangi Telegram contact yaratilmoqda'
  )

  const reusableContactId = await findReusableTelegramContactId(workspaceId, chatId, safeInfo.phone)
  if (reusableContactId) {
    const contactId = await createTelegramIdentityForContact(workspaceId, reusableContactId, chatId, safeInfo)
    logger.warn(
      { workspaceId, chatId, contactId },
      'Telegram contact already exists; reusing contact instead of creating duplicate'
    )
    return contactId
  }

  const safePhone = safeInfo.phone
  
  const identityPhone = safeInfo.phone
    ? await prisma.contactIdentity.findFirst({
        where: { workspaceId, provider: Provider.telegram, phone: safeInfo.phone },
        select: { id: true },
      })
    : null

  let contact: TelegramContactReference
  try {
    contact = await prisma.$transaction(async (tx) => {
      const createdContact = await tx.contact.create({
        data: {
          workspaceId,
          ownerId: isCentralizedRouting ? undefined : ownerId,
          name: contactName,
          avatarUrl: resolvedAvatarUrl,
          phone: safePhone,
          leadSourceId: leadSource.id,
          utmSource: 'telegram',
        },
        select: { id: true },
      })

      await tx.contactIdentity.create({
        data: {
          workspaceId,
          contactId: createdContact.id,
          provider: Provider.telegram,
          externalId: chatId,
          username: safeInfo.username,
          phone: identityPhone ? undefined : safeInfo.phone,
          firstName: safeInfo.firstName,
          lastName: safeInfo.lastName,
        } as TelegramContactIdentityCreateData,
      })

      return createdContact
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === 'P2002') {
      const reusableContactId = await findReusableTelegramContactId(workspaceId, chatId, safeInfo.phone)
      if (reusableContactId) {
        const contactId = await createTelegramIdentityForContact(workspaceId, reusableContactId, chatId, safeInfo)
        logger.warn(
          { workspaceId, chatId, contactId },
          'Telegram contact already existed after concurrent create; reusing contact'
        )
        return contactId
      }
    }

    throw error
  }
  
  logger.debug(
    {
      contactId: contact.id,
    },
    'Telegram contact yaratildi'
  )

  // Create lead for new contacts (only for non-history messages)
  if (!isHistory && !isCentralizedRouting) {
    const lead = await prisma.lead.create({
      data: {
        workspaceId,
        ownerId,
        contactId: contact.id,
        title: `Telegram: ${contactName}`,
        name: contactName,
        leadSourceId: leadSource.id,
        utmSource: 'telegram',
        status: 'NEW',
      },
    })

    broadcastRealtime(workspaceId, {
      type: 'lead.created',
      payload: { leadId: lead.id, source: 'Telegram' },
    })
  }

  return contact.id
}
