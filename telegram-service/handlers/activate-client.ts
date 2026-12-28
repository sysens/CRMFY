import { TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Raw } from 'telegram/events'
import { Api } from 'telegram'
import type { Prisma } from '@prisma/client'
import { API_HASH, API_ID, prisma } from '../config'
import { decrypt } from '../utils/crypto'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { handleSessionTerminated } from '../utils/session-handler'
import { activeClients, healthCheckIntervals } from '../state'
import { extractMediaInfo, extractSenderId, isAuthError, toTelegramTimestampMs } from '../utils/utils'
import { formatTelegramEntitiesToMarkdown } from '../utils/format-entities'
import { getTelegramClientOptions } from '../utils/client-options'
import { logTelegramClientUpdateError } from '../utils/log-throttle'
import {
  buildTelegramAvatarCacheKey,
  TELEGRAM_AVATAR_CACHE_TTL_SECONDS,
} from '../utils/avatar-cache'
import { scheduleProfilePhotoCacheFill } from '../utils/profile-photo-cache'
import { attachTelegramUpdatesCatchUp } from '../utils/updates-catch-up'
import type { Redis } from 'ioredis'

export interface ActivateClientData {
  channelAccountId: string
  requestId?: string
}

const activatingClients = new Set<string>()
type ChannelWithSession = Prisma.ChannelAccountGetPayload<{
  include: { telegramSession: true }
}>

function resolveTerminationReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)

  if (/AUTH_KEY_DUPLICATED/i.test(message)) {
    return 'auth_key_duplicated'
  }
  if (/AUTH_KEY_UNREGISTERED/i.test(message)) {
    return 'auth_key_unregistered'
  }
  if (/SESSION_REVOKED/i.test(message)) {
    return 'session_revoked'
  }
  if (/Session not authorized/i.test(message)) {
    return 'session_not_authorized'
  }

  return 'auth_error_activate'
}

function deriveTelegramPresence(status: Api.TypeUserStatus | undefined): { isOnline: boolean; lastSeen?: number } | null {
  if (!status) return null

  if (status instanceof Api.UserStatusOnline) {
    return { isOnline: true }
  }

  if (status instanceof Api.UserStatusOffline) {
    return { isOnline: false, lastSeen: status.wasOnline }
  }

  const now = Math.floor(Date.now() / 1000)
  if (status instanceof Api.UserStatusRecently) {
    return { isOnline: false, lastSeen: now - 5 * 60 }
  }

  if (status instanceof Api.UserStatusLastWeek) {
    return { isOnline: false, lastSeen: now - 7 * 24 * 60 * 60 }
  }

  if (status instanceof Api.UserStatusLastMonth) {
    return { isOnline: false, lastSeen: now - 30 * 24 * 60 * 60 }
  }

  if (status instanceof Api.UserStatusEmpty) {
    return { isOnline: false }
  }

  return null
}

async function publishUserStatusSnapshot(
  publisher: Redis | null,
  params: {
    channelAccountId: string
    workspaceId: string
    userId: string
    status: Api.TypeUserStatus | undefined
  }
): Promise<void> {
  const presence = deriveTelegramPresence(params.status)
  if (!presence) return

  await safeRedisPublish(
    publisher,
    telegramChannels.message,
    JSON.stringify({
      type: 'user_status',
      channelAccountId: params.channelAccountId,
      workspaceId: params.workspaceId,
      userId: params.userId,
      isOnline: presence.isOnline,
      lastSeen: presence.lastSeen,
      timestamp: Date.now(),
    })
  )
}

export async function handleActivateClient(publisher: Redis | null, data: ActivateClientData) {
  const { channelAccountId, requestId } = data
  const healthCheckIntervalMs = Number(process.env.TELEGRAM_HEALTHCHECK_INTERVAL_MS || 60000)
  let channel: ChannelWithSession | null = null
  let client: TelegramClient | null = null

  logger.info(`Activating client for channelAccountId: ${channelAccountId}`)

  try {
    if (activatingClients.has(channelAccountId)) {
      await safeRedisPublish(
        publisher,
        telegramChannels.activateResponse,
        JSON.stringify({
          requestId,
          channelAccountId,
          success: false,
          error: 'Activation already in progress',
        })
      )
      return
    }
    activatingClients.add(channelAccountId)

    if (activeClients.has(channelAccountId)) {
      logger.info(`Client ${channelAccountId} already active`)
      await safeRedisPublish(
        publisher,
        telegramChannels.activateResponse,
        JSON.stringify({
          requestId,
          channelAccountId,
          success: true,
          message: 'Client already active',
        })
      )
      return
    }

    channel = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      include: { telegramSession: true },
    })

    if (!channel || !channel.telegramSession) {
      throw new Error(`Channel or session not found: ${channelAccountId}`)
    }
    const activeChannel = channel
    const activeSession = activeChannel.telegramSession!

    if (activeChannel.status === 'disconnected' || activeSession.status === 'disconnected') {
      throw new Error(`Telegram channel is disconnected for ${channelAccountId}`)
    }

    const sessionString = decrypt(activeSession.sessionString)
    if (!sessionString || sessionString.length === 0) {
      throw new Error(`Empty session string for ${channelAccountId}`)
    }

    const session = new StringSession(sessionString)
    client = new TelegramClient(session, API_ID, API_HASH, getTelegramClientOptions())

    client._errorHandler = async (err: Error) => {
      logTelegramClientUpdateError(channelAccountId, err)
    }

    await client.connect()
    logger.info(`Connected client for ${channelAccountId}`)

    const isAuthorized = await client.isUserAuthorized()
    if (!isAuthorized) {
      await client.disconnect().catch(() => {})
      client = null
      throw new Error(`Session not authorized for ${channelAccountId}`)
    }

    const me = await client.getMe()
    if (!me) {
      throw new Error(`Failed to get user info for ${channelAccountId}`)
    }
    const connectedClient = client

      logger.info(`Session validated for ${channelAccountId}, user: ${me.firstName || 'Unknown'}`)

      activeClients.set(channelAccountId, connectedClient)

      // GramJS has no catch-up of its own: recover updates missed while disconnected / inactive.
      const catchUp = attachTelegramUpdatesCatchUp({
        client: connectedClient,
        channelAccountId,
        publisher,
        isActive: () => activeClients.get(channelAccountId) === connectedClient,
      })

      const terminateSession = (reason: string) => {
        handleSessionTerminated({
          channelAccountId,
          workspaceId: activeChannel.workspaceId,
          reason,
          publisher,
        })
      }

      const healthCheckInterval = setInterval(async () => {
        try {
          if (!activeClients.has(channelAccountId)) {
            clearInterval(healthCheckInterval)
            healthCheckIntervals.delete(channelAccountId)
            return
          }

          const currentClient = activeClients.get(channelAccountId)
          if (!currentClient) {
            clearInterval(healthCheckInterval)
            healthCheckIntervals.delete(channelAccountId)
            return
          }

          if (!currentClient.connected) {
            logger.warn(`Client ${channelAccountId} disconnected, attempting reconnect...`)
            if (currentClient === connectedClient) catchUp.markGap('healthcheck-reconnect')
            try {
              await currentClient.connect()
            } catch (error) {
              logger.error(`Failed to reconnect client ${channelAccountId}:`, error)
              if (isAuthError(error)) {
                clearInterval(healthCheckInterval)
                healthCheckIntervals.delete(channelAccountId)
                await terminateSession('auth_error_reconnect')
                return
              }
            }
          }

          const stillAuthorized = await currentClient.isUserAuthorized()
          if (!stillAuthorized) {
            clearInterval(healthCheckInterval)
            healthCheckIntervals.delete(channelAccountId)
            await terminateSession('session_revoked')
            return
          }

          // Retry a pending catch-up or advance the committed updates state.
          if (currentClient === connectedClient) {
            await catchUp.tick()
          }
        } catch (error) {
          logger.error(`Health check failed for ${channelAccountId}:`, error)
          
          if (isAuthError(error)) {
            clearInterval(healthCheckInterval)
            healthCheckIntervals.delete(channelAccountId)
            await terminateSession('auth_error_healthcheck')
          }
        }
      }, healthCheckIntervalMs)

      healthCheckIntervals.set(channelAccountId, healthCheckInterval)

    client.addEventHandler(async (event: NewMessageEvent) => {
      try {
        logger.debug(`Event received for ${channelAccountId}`)
        const message = event.message

        const chat = await message.getChat().catch((error) => {
          logger.error(`Failed to get chat for message ${message.id}:`, error)
          return null
        })

        const peerType = (message.peerId as { className?: string } | undefined)?.className
        const isUserPeer = peerType === 'PeerUser'
        const isUserChat = chat?.className === 'User' || isUserPeer
        if (!isUserChat) {
          const typeLabel = chat?.className ?? peerType ?? 'unknown'
          logger.debug(`Ignoring non-user chat: ${typeLabel}`)
          return
        }

        const chatIdValue =
          message.chatId?.toString() ??
          (isUserPeer ? (message.peerId as { userId?: number } | undefined)?.userId?.toString() : undefined)

        if (!chatIdValue) {
          logger.warn('Could not resolve chatId for incoming message', {
            messageId: message.id,
            peerType,
            peerId: message.peerId,
          })
          return
        }

        const senderId = extractSenderId(message as Api.Message)
        const out = Boolean((message as Api.Message).out)
        // Shaxsiy chatda conversation doim "boshqa" user (kontakt) ID: kiruvchida = yuboruvchi, chiquvchida = peer
        const effectiveChatId = out ? chatIdValue : (senderId ?? chatIdValue)

        const mediaInfo = extractMediaInfo(message as Api.Message)
        const groupedId = (message as Api.Message).groupedId?.toString()

        // User ma'lumotlarini olish (ism, familiya, username, phone)
        let firstName: string | undefined
        let lastName: string | undefined
        let username: string | undefined
        let phone: string | undefined
        let avatarUrl: string | undefined
        let statusSnapshot: Api.TypeUserStatus | undefined
        const fallbackUser = chat && 'firstName' in chat ? (chat as Api.User) : null

        // 1) message.getSender() – cache’dan (tez)
        if (client && (senderId || chatIdValue)) {
          try {
            const sender = await message.getSender()
            if (sender && 'firstName' in sender) {
              const u = sender as Api.User
              if (u.bot) {
                logger.debug(`Skipping message from bot (getSender): ${senderId ?? chatIdValue}`)
                return
              }
              firstName = u.firstName
              lastName = u.lastName || undefined
              username = u.username || undefined
              phone = u.phone || undefined
              statusSnapshot = u.status
            }
          } catch {
            // ignore
          }
        }

        if (senderId) {
          try {
            const userEntity = await connectedClient.getEntity(senderId)
            if (userEntity && 'firstName' in userEntity) {
              const user = userEntity as Api.User
              if (user.bot) {
                logger.debug(`Skipping message from bot: ${senderId}`)
                return
              }
              firstName = user.firstName
              lastName = user.lastName || undefined
              username = user.username || undefined
              phone = user.phone || undefined
              statusSnapshot = user.status
            }
          } catch (error) {
            logger.debug(`Could not get user entity for ${senderId}: ${error instanceof Error ? error.message : 'Unknown error'}`)
            if (!firstName && effectiveChatId && client) {
              try {
                const peerEntity = await client.getEntity(effectiveChatId)
                if (peerEntity && 'firstName' in peerEntity && !(peerEntity as Api.User).bot) {
                  firstName = (peerEntity as Api.User).firstName
                  lastName = (peerEntity as Api.User).lastName || undefined
                  username = (peerEntity as Api.User).username || undefined
                  phone = (peerEntity as Api.User).phone || undefined
                  statusSnapshot = (peerEntity as Api.User).status
                }
              } catch {
                // ignore
              }
            }
          }
          // 3) getDialogs orqali – ro‘yxatda bor bo‘lsa ism olinadi
          if (!firstName && effectiveChatId && client) {
            try {
              for await (const dialog of client.iterDialogs({ limit: 100 })) {
                if (!dialog.entity || dialog.id?.toString() !== effectiveChatId) continue
                if (dialog.entity.className === 'User' && 'firstName' in dialog.entity) {
                  const u = dialog.entity as Api.User
                  if (u.bot) break
                  firstName = u.firstName
                  lastName = u.lastName || undefined
                  username = u.username || undefined
                  phone = u.phone || undefined
                  statusSnapshot = u.status
                  break
                }
              }
            } catch {
              // ignore
            }
          }
          if (!firstName && fallbackUser) {
            firstName = fallbackUser.firstName
            lastName = fallbackUser.lastName || undefined
            username = fallbackUser.username || undefined
            phone = (fallbackUser as Api.User).phone || undefined
            statusSnapshot = (fallbackUser as Api.User).status
          }
          // Avatar: cache yoki yuklab payload'ga qo'shish (CRM uchun)
          const avatarCacheKey = buildTelegramAvatarCacheKey(senderId)
          try {
            const cachedAvatar = await publisher?.get(avatarCacheKey)
            if (cachedAvatar) {
              avatarUrl = cachedAvatar
            } else {
              try {
                const { uploadToR2 } = await import('../utils/r2-storage')
                const buffer = await connectedClient.downloadProfilePhoto(senderId) as Buffer
                if (buffer && buffer.length > 0) {
                  const fileName = `profile_${senderId}_${Date.now()}.jpg`
                  const r2Key = `${activeChannel.workspaceId}/telegram/avatars/${fileName}`
                  const url = await uploadToR2(r2Key, buffer, 'image/jpeg')
                  avatarUrl = url
                  await publisher?.setex(avatarCacheKey, TELEGRAM_AVATAR_CACHE_TTL_SECONDS, url)
                  logger.info(`Profile photo uploaded for user ${senderId}: ${url}`)
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err)
                logger.debug(`Could not download profile photo for ${senderId}: ${msg}`)
                avatarUrl = `[Avatar xato] ${msg}`
              }
            }
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error)
            logger.debug(`Avatar cache check failed for ${senderId}: ${msg}`)
            avatarUrl = `[Avatar xato] ${msg}`
          }
        } else if (fallbackUser) {
          if ((fallbackUser as Api.User).bot) {
            logger.debug(`Skipping message from bot (fallback): ${effectiveChatId}`)
            return
          }
          firstName = fallbackUser.firstName
          lastName = fallbackUser.lastName || undefined
          username = fallbackUser.username || undefined
          phone = (fallbackUser as Api.User).phone || undefined
          statusSnapshot = (fallbackUser as Api.User).status
        }

        // Chiquvchi xabarda CRM uchun kontakt = peer (suhbatdoshi), shuning uchun peer ma'lumotlarini yuboramiz.
        // Bot bo'lsa ham peer ma'lumotini qo'yamiz, aks holda sender (o'zimiz) ma'lumoti qolib ketadi.
        if (effectiveChatId) {
          try {
            const peerEntity = await connectedClient.getEntity(effectiveChatId)
            if (peerEntity && 'firstName' in peerEntity) {
              const u = peerEntity as Api.User
              // CRM inbox faqat mijoz/private userlar uchun.
              // Bot chatlar (masalan BotFather) inboxga tushmasin.
              if (u.bot) {
                logger.info(`Skipping outgoing message to bot chat: ${effectiveChatId}`)
                return
              }
              firstName = u.firstName
              lastName = u.lastName || undefined
              username = u.username || undefined
              phone = u.phone || undefined
              statusSnapshot = u.status
              const peerAvatarKey = buildTelegramAvatarCacheKey(effectiveChatId)
              try {
                avatarUrl = await publisher?.get(peerAvatarKey) ?? undefined
              } catch {
                // ignore
              }
              if (!avatarUrl && publisher) {
                scheduleProfilePhotoCacheFill({
                  publisher,
                  client: connectedClient,
                  workspaceId: activeChannel.workspaceId,
                  userId: effectiveChatId,
                })
              }
            }
          } catch (e) {
            logger.debug(`Outgoing: could not get peer entity: ${e instanceof Error ? e.message : String(e)}`)
          }
        }

        const rawText = message.message ?? message.text ?? ''
        const text = formatTelegramEntitiesToMarkdown(rawText, message.entities) || rawText
        if (effectiveChatId) {
          await publishUserStatusSnapshot(publisher, {
            channelAccountId,
            workspaceId: activeChannel.workspaceId,
            userId: effectiveChatId,
            status: statusSnapshot,
          })
        }
        const publishOutcome = await safeRedisPublish(
          publisher,
          telegramChannels.message,
          JSON.stringify({
            channelAccountId: channelAccountId,
            workspaceId: activeChannel.workspaceId,
            chatId: effectiveChatId,
            messageId: message.id,
            text,
            fromId: senderId,
            firstName,
            lastName,
            username,
            phone,
            avatarUrl,
            media: mediaInfo ? true : false,
            mediaInfo,
            groupedId,
            // Provider vaqti (message.date – unix soniya)
            timestamp: toTelegramTimestampMs(message.date),
            isOutgoing: out,
          })
        )
        if (publishOutcome !== 'delivered') {
          // Bridge down / Redis xatosi – catch-up qayta yuboradi
          catchUp.reportUndelivered(publishOutcome, message.id)
          return
        }

        logger.debug(
          `Message published to Redis: ${channelAccountId}, chatId: ${message.chatId}, text: ${text?.substring(0, 50)}`
        )
      } catch (error) {
        logger.error(`Error processing message event for ${channelAccountId}:`, error)
      }
    }, new NewMessage({}))

    // User online/offline status o'zgarishi
    client.addEventHandler(
      async (update: Api.TypeUpdate) => {
        if (!(update instanceof Api.UpdateUserStatus)) {
          return
        }

        const userId = update.userId?.toString()
        if (!userId) return

        await publishUserStatusSnapshot(publisher, {
          channelAccountId,
          workspaceId: activeChannel.workspaceId,
          userId,
          status: update.status,
        })
      },
      new Raw({ types: [Api.UpdateUserStatus] })
    )

    // Qo'ng'iroq xabarlari (MessageService) NewMessage da kelmaydi – Raw orqali qayta ishlaymiz.
    client.addEventHandler(
      async (update: Api.TypeUpdate) => {
        if (
          !(update instanceof Api.UpdateNewMessage || update instanceof Api.UpdateNewChannelMessage) ||
          !(update.message instanceof Api.MessageService) ||
          !(update.message.action instanceof Api.MessageActionPhoneCall)
        ) {
          return
        }
        const message = update.message as Api.MessageService
        if (!(message.peerId instanceof Api.PeerUser)) {
          logger.debug(`Ignoring non-user chat for call message ${message.id}`)
          return
        }
        try {
          const chatIdStr = message.chatId?.toString?.() ?? (message.peerId as Api.PeerUser).userId?.toString?.()
          if (!chatIdStr) return
          const out = Boolean(message.out)
          const action = message.action as Api.MessageActionPhoneCall
          const durationSec = action.duration ?? 0
          const reason = action.reason
          let callType: 'outgoing' | 'incoming' | 'missed' | 'declined' | 'canceled'
          let text: string
          if (reason instanceof Api.PhoneCallDiscardReasonMissed) {
            callType = out ? 'canceled' : 'missed'
            text = out ? 'Canceled call' : 'Missed call'
          } else if (reason instanceof Api.PhoneCallDiscardReasonBusy) {
            callType = 'declined'
            text = 'Declined call'
          } else {
            callType = out ? 'outgoing' : 'incoming'
            text = out ? 'Outgoing call' : 'Incoming call'
          }
          let firstName: string | undefined
          let lastName: string | undefined
          let username: string | undefined
          let phone: string | undefined
          const peerId = chatIdStr
          if (peerId) {
            try {
              const userEntity = await connectedClient.getEntity(peerId)
              if (userEntity && 'firstName' in userEntity) {
                firstName = (userEntity as Api.User).firstName
                lastName = (userEntity as Api.User).lastName || undefined
                username = (userEntity as Api.User).username || undefined
                phone = (userEntity as Api.User).phone || undefined
              }
            } catch {
              // ignore
            }
          }
          const callOutcome = await safeRedisPublish(
            publisher,
            telegramChannels.message,
            JSON.stringify({
              channelAccountId,
              workspaceId: activeChannel.workspaceId,
              chatId: chatIdStr,
              messageId: message.id,
              text,
              fromId: chatIdStr,
              firstName,
              lastName,
              username,
              phone,
              timestamp: toTelegramTimestampMs(message.date),
              callType,
              callDurationSeconds: durationSec > 0 ? durationSec : undefined,
              isOutgoing: out,
            })
          )
          if (callOutcome !== 'delivered') catchUp.reportUndelivered(callOutcome, message.id)
          logger.debug(`Call message published (Raw): ${callType}, duration=${durationSec}s, chatId=${chatIdStr}`)
        } catch (err) {
          logger.error(`Failed to publish call message for ${channelAccountId}:`, err)
        }
      },
      new Raw({ types: [Api.UpdateNewMessage, Api.UpdateNewChannelMessage] })
    )

    logger.info(`Client ${channelAccountId} activated successfully with message listener`)

    // Handlerlar tayyor – faol bo'lmagan davrda o'tkazib yuborilgan xabarlarni tiklash (background).
    void catchUp.run('activate')

    await safeRedisPublish(
      publisher,
      telegramChannels.activateResponse,
      JSON.stringify({
        requestId,
        channelAccountId,
        success: true,
        user: {
          id: (me as Api.User).id?.toString(),
          firstName: (me as Api.User).firstName,
          lastName: (me as Api.User).lastName,
          username: (me as Api.User).username,
        },
      })
    )
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`Failed to activate client ${channelAccountId}:`, errorMessage)

    if (client) {
      await client.disconnect().catch(() => {})
    }

    if (channel && isAuthError(error)) {
      await handleSessionTerminated({
        channelAccountId,
        workspaceId: channel.workspaceId,
        reason: resolveTerminationReason(error),
        publisher,
      })
    }

    await safeRedisPublish(
      publisher,
      telegramChannels.activateResponse,
      JSON.stringify({
        requestId,
        channelAccountId,
        success: false,
        error: errorMessage,
      })
    )
  } finally {
    activatingClients.delete(channelAccountId)
  }
}
