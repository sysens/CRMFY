import { Api, TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Raw } from 'telegram/events'
import { API_HASH, API_ID, prisma } from './config'
import { decrypt } from './utils/crypto'
import { logger } from './utils/logger'
import { safeRedisPublish, telegramChannels } from './utils/redis'
import { handleSessionTerminated, resolveTerminationReason } from './utils/session-handler'
import { getTelegramClientOptions, isTelegramWssEnabled } from './utils/client-options'
import { logTelegramClientUpdateError } from './utils/log-throttle'
import {
  buildTelegramAvatarCacheKey,
} from './utils/avatar-cache'
import { scheduleProfilePhotoCacheFill } from './utils/profile-photo-cache'
import {
  activatingClients,
  activeClients,
  tempClients,
  tempClientTimestamps,
  TEMP_CLIENT_TTL,
} from './state'
import {
  extractMediaInfo,
  extractSenderId,
  getMessageText,
  isAuthError,
  TELEGRAM_SERVICE_USER_ID,
  toTelegramTimestampMs,
} from './utils/utils'
import { connectAuthorizedClient, warmEntityCache } from './utils/client-connection'
import { startClientHealthCheck } from './utils/client-health-check'
import { formatTelegramEntitiesToMarkdown } from './utils/format-entities'
import { attachTelegramUpdatesCatchUp } from './utils/updates-catch-up'
import { publishMessageEdit } from './utils/message-edits'
import { publishReadUpdate } from './utils/read-updates'
import { publishUserStatusSnapshot } from './utils/user-status'
import type { Redis } from 'ioredis'

export function startTempClientCleanup() {
  return setInterval(() => {
    const now = Date.now()
    for (const [sessionId, client] of tempClients.entries()) {
      const createdAt = tempClientTimestamps.get(sessionId) || 0
      const clientAge = now - createdAt
      if (clientAge > TEMP_CLIENT_TTL) {
        logger.warn(`Cleaning up stale temp client: ${sessionId}`)
        client.destroy().catch(() => {})
        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      }
    }
  }, 5 * 60 * 1000)
}

const STARTUP_RETRY_DELAY_MS = 60_000

function scheduleStartupRetry(publisher: Redis | null, channelIds: string[]): void {
  setTimeout(() => {
    initializeTelegramClients(publisher, channelIds).catch((error: unknown) => {
      logger.error('Telegram startup retry failed:', error)
      scheduleStartupRetry(publisher, channelIds)
    })
  }, STARTUP_RETRY_DELAY_MS).unref()
}

/** Brings all connected accounts online; accounts that cannot be reached are retried later. */
export async function initializeTelegramClients(publisher: Redis | null, onlyChannelIds?: string[]) {
  logger.info('Telegram client transport configuration', {
    useWss: isTelegramWssEnabled(),
    connectionRetries: Number(process.env.TELEGRAM_CONNECTION_RETRIES || 5),
  })

  const channels = await prisma.channelAccount.findMany({
    where: {
      provider: 'telegram',
      status: { in: ['active', 'connected'] },
      ...(onlyChannelIds ? { id: { in: onlyChannelIds } } : {}),
    },
    include: {
      telegramSession: true,
    },
  })

  logger.info(`Found ${channels.length} Telegram channels`)

  // Returns false when the account could not be reached and should be tried again later.
  const startChannel = async (channel: (typeof channels)[number]): Promise<boolean> => {
    try {
      if (!channel.telegramSession) {
        logger.warn(`No telegramSession for ${channel.id}, skipping`)
        return true
      }

      const encryptedSessionString = channel.telegramSession.sessionString
      const sessionString = decrypt(encryptedSessionString)

      if (!sessionString || sessionString.length === 0) {
        logger.error(`Empty session string after decryption for ${channel.id}`)
        return true
      }

      const session = new StringSession(sessionString)
      const client = new TelegramClient(session, API_ID, API_HASH, getTelegramClientOptions())

      // TIMEOUT (ping javob bermasa) va boshqa update xatolarini ushlab, process o'chmasin; kutubxona reconnect qiladi
      client._errorHandler = async (err: Error) => {
        logTelegramClientUpdateError(channel.id, err)
      }

      try {
        const me = await connectAuthorizedClient(client)
        logger.info(`Session validated for ${channel.id}, user: ${me.firstName || 'Unknown'}`)
      } catch (error) {
        await client.destroy().catch(() => {})
        // The outer catch marks a dead session as disconnected; anything else is worth another try.
        if (isAuthError(error)) throw error
        logger.error(`Telegram is unreachable for ${channel.id}, will retry:`, error)
        return false
      }

        activeClients.set(channel.id, client)

        // GramJS has no catch-up of its own: recover updates missed while disconnected / down.
        const catchUp = attachTelegramUpdatesCatchUp({
          client,
          channelAccountId: channel.id,
          publisher,
          isActive: () => activeClients.get(channel.id) === client,
        })

        client.addEventHandler(async (update: Api.TypeUpdate) => {
          try {
            // User online/offline status o'zgarishi
            if (update instanceof Api.UpdateUserStatus) {
              const userId = update.userId?.toString()
              if (!userId) return

              await publishUserStatusSnapshot(publisher, {
                channelAccountId: channel.id,
                workspaceId: channel.workspaceId,
                userId,
                status: update.status,
              })
              return
            }

            const account = { channelAccountId: channel.id, workspaceId: channel.workspaceId }
            if (await publishReadUpdate(publisher, account, update, catchUp)) return
            await publishMessageEdit(publisher, account, update, catchUp)
          } catch (error) {
            logger.error(`Error handling raw update for ${channel.id}:`, error)
          }
        }, new Raw({}))

        startClientHealthCheck({
          client,
          channelAccountId: channel.id,
          workspaceId: channel.workspaceId,
          publisher,
          catchUp,
        })

        client.addEventHandler(async (event: NewMessageEvent) => {
        try {
          logger.debug(`Event received for ${channel.id}`)
          const message = event.message

          let chat = await message.getChat().catch((error) => {
            logger.warn(`getChat failed for message ${message.id}:`, error?.message ?? error)
            return null
          })

          // GramJS getChat() entity cache ga tayanadi; yangi peer cache'da bo'lmasa undefined qaytadi.
          // Avval getEntity(peerId) bilan cache ni to'ldirib, getChat() ni qayta urinib ko'ramiz.
          if (!chat && message.peerId && client) {
            try {
              await client.getEntity(message.peerId)
              chat = await message.getChat().catch(() => null)
            } catch {
              // getEntity ham muvaffaqiyatsiz (masalan cheklangan user); fallback ga o'tamiz
            }
          }

          // getChat() muvaffaqiyatsiz bo'lsa ham shaxsiy chat uchun peerId orqali davom etamiz
          const isPrivateByPeer = message.peerId instanceof Api.PeerUser
          const chatIdFromPeer =
            isPrivateByPeer && message.chatId != null ? message.chatId.toString() : undefined
          const isPrivateUserChat = isPrivateByPeer || chat?.className === 'User'

          if (!chat) {
            if (isPrivateByPeer && chatIdFromPeer) {
              // Shaxsiy chat, lekin entity cache bo'sh – chatId message.peerId dan (GramJS chatId getter)
              logger.debug(
                `Using peerId fallback for message ${message.id} (chatId=${chatIdFromPeer})`
              )
            } else {
              logger.warn(`Could not get chat for message ${message.id}, skipping`)
              return
            }
          } else if (chat && chat.className !== 'User') {
            logger.debug(`Ignoring non-user chat: ${chat.className}`)
            return
          }

          const senderId = extractSenderId(message as Api.Message)
          const mediaInfo = extractMediaInfo(message as Api.Message)
          const chatIdStr = chatIdFromPeer ?? message.chatId?.toString()
          const out = Boolean((message as Api.Message).out)
          // Shaxsiy chatda conversation doim "boshqa" user (kontakt) ID bilan: kiruvchida = yuboruvchi, chiquvchida = peer
          const effectiveChatId =
            isPrivateUserChat && chatIdStr
              ? (out ? chatIdStr : (senderId ?? chatIdStr))
              : chatIdStr
          // GramJS da groupedId BigInt bo'lishi mumkin
          const groupedId = (message as Api.Message).groupedId?.toString()

          if (!effectiveChatId) {
            logger.warn(`No chatId for message ${message.id}, skipping`)
            return
          }
          if (effectiveChatId === TELEGRAM_SERVICE_USER_ID) return

          // Qo'ng'iroq xabari (MessageService + MessageActionPhoneCall)
          const isMessageService = 'action' in message && message.action != null
          if (isMessageService && message.action instanceof Api.MessageActionPhoneCall) {
            const action = message.action as Api.MessageActionPhoneCall
            const out = Boolean((message as Api.Message).out)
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
            try {
              const me = await client.getMe()
              const myUserId = me?.id?.toString()
              const fromId = out ? myUserId : chatIdStr
              const peerId = out ? chatIdStr : myUserId
              if (peerId && client) {
                const userEntity = await client.getEntity(peerId)
                if (userEntity && 'firstName' in userEntity) {
                  firstName = (userEntity as Api.User).firstName
                  lastName = (userEntity as Api.User).lastName || undefined
                  username = (userEntity as Api.User).username || undefined
                  phone = (userEntity as Api.User).phone || undefined
                }
              }
              const callOutcome = await safeRedisPublish(
                publisher,
                telegramChannels.message,
                JSON.stringify({
                  channelAccountId: channel.id,
                  workspaceId: channel.workspaceId,
                  chatId: chatIdStr,
                  messageId: message.id,
                  text,
                  fromId,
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
              logger.debug(`Call message published: ${callType}, duration=${durationSec}s`)
            } catch (err) {
              logger.error(`Failed to publish call message for ${channel.id}:`, err)
            }
            return
          }

          // User ma'lumotlarini olish (ism, familiya, username, phone)
          let firstName: string | undefined
          let lastName: string | undefined
          let username: string | undefined
          let phone: string | undefined
          let avatarUrl: string | undefined
          let statusSnapshot: Api.TypeUserStatus | undefined
          const fallbackUser = chat && 'firstName' in chat ? (chat as Api.User) : null

          // 1) message.getSender() – cache’dan yoki xabar orqali yuboruvchi (tez)
          if (!firstName && client && (senderId || chatIdStr)) {
            try {
              const sender = await message.getSender()
              if (sender && 'firstName' in sender) {
                const u = sender as Api.User
                if (u.bot) {
                  logger.debug(`Skipping message from bot (getSender): ${senderId ?? chatIdStr}`)
                  return
                }
                firstName = u.firstName
                lastName = u.lastName || undefined
                username = u.username || undefined
                phone = u.phone || undefined
                statusSnapshot = u.status
                logger.debug(`User info from getSender(): ${firstName} ${lastName ?? ''}`)
              }
            } catch (e) {
              logger.debug(`getSender failed: ${e instanceof Error ? e.message : String(e)}`)
            }
          }

          if (senderId && client) {
            try {
              const userEntity = await client.getEntity(senderId)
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
                logger.debug('User info resolved from getEntity', { firstName, lastName, username, phone })

                // Faqat cache'dan avatar – tez yetkazish uchun xabar avval Redis'ga, avatar keyin
                const avatarCacheKey = buildTelegramAvatarCacheKey(senderId)
                try {
                  const cachedAvatar = await publisher?.get(avatarCacheKey)
                  if (cachedAvatar) avatarUrl = cachedAvatar
                  // Cache'da yo'q bo'lsa avatarUrl undefined qoladi; xabar darhol yuboriladi, avatar keyinroq background'da
                } catch {
                  // ignore
                }
                // Avatar cache'da yo'q bo'lsa – background'da yuklab, keyingi xabarlar uchun cache'ga yozamiz
                if (!avatarUrl && client && publisher) {
                  scheduleProfilePhotoCacheFill({
                    publisher,
                    client,
                    workspaceId: channel.workspaceId,
                    userId: senderId,
                  })
                }
              }
            } catch (error) {
              logger.debug(`Could not get user entity for ${senderId}: ${error instanceof Error ? error.message : 'Unknown error'}`)
              // Shaxsiy chatda getEntity(senderId) muvaffaqiyatsiz bo'lsa, chatId = boshqa user – birinchi fallback
              if (!firstName && effectiveChatId && client && isPrivateUserChat) {
                try {
                  const peerEntity = await client.getEntity(effectiveChatId)
                  if (peerEntity && 'firstName' in peerEntity && !(peerEntity as Api.User).bot) {
                    firstName = (peerEntity as Api.User).firstName
                    lastName = (peerEntity as Api.User).lastName || undefined
                    username = (peerEntity as Api.User).username || undefined
                    phone = (peerEntity as Api.User).phone || undefined
                    statusSnapshot = (peerEntity as Api.User).status
                    logger.debug(`User info from chatId fallback: ${firstName} ${lastName ?? ''}`)
                  }
                } catch {
                  // ignore
                }
              }
            }
            // 3) getDialogs orqali – ro‘yxatda bor bo‘lsa ism olinadi
            if (!firstName && effectiveChatId && client && isPrivateUserChat) {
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
                    logger.debug(`User info from getDialogs: ${firstName} ${lastName ?? ''}`)
                    break
                  }
                }
              } catch (e) {
                logger.debug(`getDialogs fallback failed: ${e instanceof Error ? e.message : String(e)}`)
              }
            }
            if (!firstName && fallbackUser) {
              firstName = fallbackUser.firstName
              lastName = fallbackUser.lastName || undefined
              username = fallbackUser.username || undefined
              phone = (fallbackUser as Api.User).phone || undefined
              statusSnapshot = (fallbackUser as Api.User).status
              logger.debug('User info resolved from chat fallback', { firstName, lastName, username, phone })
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
            logger.debug('User info resolved from chat fallback', { firstName, lastName, username, phone })
          }

          // Chiquvchi xabarda CRM uchun kontakt = peer (suhbatdoshi), emas sender.
          // Bot bo'lsa ham peer ma'lumotlarini qo'yamiz, aks holda sender (o'zimiz) ma'lumoti qolib ketadi.
          if (out && effectiveChatId && client && isPrivateUserChat) {
            let peerResolved = false
            try {
              const peerEntity = await client.getEntity(effectiveChatId)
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
                peerResolved = true
                const peerAvatarKey = buildTelegramAvatarCacheKey(effectiveChatId)
                try {
                  avatarUrl = await publisher?.get(peerAvatarKey) ?? undefined
                } catch {
                  // ignore
                }
                if (!avatarUrl && publisher) {
                  scheduleProfilePhotoCacheFill({
                    publisher,
                    client,
                    workspaceId: channel.workspaceId,
                    userId: effectiveChatId,
                  })
                }
              }
            } catch (e) {
              logger.debug(`Outgoing: could not get peer entity: ${e instanceof Error ? e.message : String(e)}`)
            }

            // getEntity muvaffaqiyatsiz bo'lsa, oldingi blocklarda fallback orqali sender (o'zimiz)
            // ma'lumotlari to'planib qolgan bo'ladi. Bularni payloadga leak qilmaslik uchun tozalaymiz —
            // CRM receiver bu holatda kontakt nomini `Telegram <chatId>` placeholder qilib qo'yadi va
            // suhbatdosh javob berganda haqiqiy ma'lumotlar yangilanadi.
            if (!peerResolved) {
              firstName = undefined
              lastName = undefined
              username = undefined
              phone = undefined
              avatarUrl = undefined
              statusSnapshot = undefined
              logger.debug(
                `Outgoing peer entity unresolved for ${effectiveChatId}; cleared sender-leaked fields before publish`
              )
            }
          }

          const rawText = getMessageText(message)
          const text = formatTelegramEntitiesToMarkdown(rawText, message.entities) || rawText
          await publishUserStatusSnapshot(publisher, {
            channelAccountId: channel.id,
            workspaceId: channel.workspaceId,
            userId: effectiveChatId,
            status: statusSnapshot,
          })
          const messageData = {
            channelAccountId: channel.id,
            workspaceId: channel.workspaceId,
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
            groupedId, // Media album uchun
            // Provider vaqti (message.date – unix soniya); catch-up orqali kechikib kelgan xabarlar ham to'g'ri vaqtda
            timestamp: toTelegramTimestampMs(message.date),
            // GramJS message.out – shu akkaunt yuborgan-xabarlari
            isOutgoing: out,
          }
          
          logger.debug('Publishing telegram message to Redis', {
            chatId: effectiveChatId,
            messageId: message.id,
            text: text?.substring(0, 50),
            firstName,
            lastName,
            username,
            phone,
            avatarUrl: avatarUrl ? 'mavjud' : 'yo\'q',
          })
          
          const publishOutcome = await safeRedisPublish(
            publisher,
            telegramChannels.message,
            JSON.stringify(messageData)
          )
          if (publishOutcome !== 'delivered') {
            // Bridge down / Redis xatosi – xabar yo'qolmasin, catch-up qayta yuboradi
            catchUp.reportUndelivered(publishOutcome, message.id)
            return
          }

          logger.debug(
            `Message published to Redis: ${channel.id}, chatId: ${effectiveChatId}, text: ${text?.substring(0, 50)}`
          )
        } catch (error) {
          logger.error(`Error processing message event for ${channel.id}:`, error)
        }
      }, new NewMessage({}))

        // Qo'ng'iroq xabarlari (MessageService) NewMessage da kelmaydi – faqat Api.Message qabul qilinadi. Raw orqali qayta ishlaymiz.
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
              const peerId = out ? chatIdStr : (message.fromId && 'userId' in message.fromId ? message.fromId.userId?.toString() : chatIdStr)
              if (peerId && client) {
                try {
                  const userEntity = await client.getEntity(peerId)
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
                  channelAccountId: channel.id,
                  workspaceId: channel.workspaceId,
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
              logger.error(`Failed to publish call message for ${channel.id}:`, err)
            }
          },
          new Raw({ types: [Api.UpdateNewMessage, Api.UpdateNewChannelMessage] })
        )

        // Handlerlar ro'yxatdan o'tgach – servis o'chiq bo'lgan vaqtdagi xabarlarni tiklash (background).
        void catchUp.run('startup')
        warmEntityCache(client, channel.id)
    } catch (error) {
      logger.error(`Failed to connect ${channel.id}:`, error)

      if (isAuthError(error)) {
        await handleSessionTerminated({
          channelAccountId: channel.id,
          workspaceId: channel.workspaceId,
          reason: resolveTerminationReason(error),
          publisher,
        })
      }
    }
    return true
  }

  const retryIds: string[] = []
  for (const channel of channels) {
    if (activeClients.has(channel.id)) continue
    // The CRM is activating this account right now; the retry only acts if that fails.
    if (activatingClients.has(channel.id)) {
      retryIds.push(channel.id)
      continue
    }
    activatingClients.add(channel.id)
    try {
      if (!(await startChannel(channel))) retryIds.push(channel.id)
    } finally {
      activatingClients.delete(channel.id)
    }
  }

  if (retryIds.length > 0) scheduleStartupRetry(publisher, retryIds)
}
