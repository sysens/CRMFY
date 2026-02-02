import { TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Api } from 'telegram'
import { API_HASH, API_ID, prisma } from '../config'
import { decrypt } from '../utils/crypto'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels, withTelegramPrefix } from '../utils/redis'
import { handleSessionTerminated } from '../utils/session-handler'
import { activeClients, healthCheckIntervals } from '../state'
import { extractMediaInfo, extractSenderId, isAuthError } from '../utils/utils'
import type { Redis } from 'ioredis'

export interface ActivateClientData {
  channelAccountId: string
  requestId?: string
}

const activatingClients = new Set<string>()

export async function handleActivateClient(publisher: Redis | null, data: ActivateClientData) {
  const { channelAccountId, requestId } = data
  const healthCheckIntervalMs = Number(process.env.TELEGRAM_HEALTHCHECK_INTERVAL_MS || 60000)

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

    const channel = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      include: { telegramSession: true },
    })

    if (!channel || !channel.telegramSession) {
      throw new Error(`Channel or session not found: ${channelAccountId}`)
    }

    const sessionString = decrypt(channel.telegramSession.sessionString)
    if (!sessionString || sessionString.length === 0) {
      throw new Error(`Empty session string for ${channelAccountId}`)
    }

    const session = new StringSession(sessionString)
    const client = new TelegramClient(session, API_ID, API_HASH, {
      connectionRetries: 5,
    })

    client._errorHandler = async (err: Error) => {
      if (err?.message === 'TIMEOUT') {
        logger.warn(`Telegram update loop TIMEOUT (ping) for ${channelAccountId}, client will reconnect`)
      } else {
        logger.error(`Telegram client update error for ${channelAccountId}:`, err)
      }
    }

    await client.connect()
    logger.info(`Connected client for ${channelAccountId}`)

    const isAuthorized = await client.isUserAuthorized()
    if (!isAuthorized) {
      throw new Error(`Session not authorized for ${channelAccountId}`)
    }

    const me = await client.getMe()
    if (!me) {
      throw new Error(`Failed to get user info for ${channelAccountId}`)
    }

      logger.info(`Session validated for ${channelAccountId}, user: ${me.firstName || 'Unknown'}`)

      activeClients.set(channelAccountId, client)

      const terminateSession = (reason: string) => {
        handleSessionTerminated({
          channelAccountId,
          workspaceId: channel.workspaceId,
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
        const mediaInfo = extractMediaInfo(message as Api.Message)
        const groupedId = (message as Api.Message).groupedId?.toString()

        // User ma'lumotlarini olish (ism, familiya, username, phone)
        let firstName: string | undefined
        let lastName: string | undefined
        let username: string | undefined
        let phone: string | undefined
        let avatarUrl: string | undefined
        const fallbackUser = chat && 'firstName' in chat ? (chat as Api.User) : null

        if (senderId) {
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
            }
          } catch (error) {
            logger.debug(`Could not get user entity for ${senderId}: ${error instanceof Error ? error.message : 'Unknown error'}`)
            if (!firstName && chatIdValue && client) {
              try {
                const peerEntity = await client.getEntity(chatIdValue)
                if (peerEntity && 'firstName' in peerEntity && !(peerEntity as Api.User).bot) {
                  firstName = (peerEntity as Api.User).firstName
                  lastName = (peerEntity as Api.User).lastName || undefined
                  username = (peerEntity as Api.User).username || undefined
                  phone = (peerEntity as Api.User).phone || undefined
                }
              } catch {
                // ignore
              }
            }
          }
          if (!firstName && fallbackUser) {
            firstName = fallbackUser.firstName
            lastName = fallbackUser.lastName || undefined
            username = fallbackUser.username || undefined
            phone = (fallbackUser as Api.User).phone || undefined
          }
          // Avatar: cache yoki yuklab payload'ga qo'shish (CRM uchun)
          const avatarCacheKey = withTelegramPrefix(`telegram:avatar:${senderId}`)
          try {
            const cachedAvatar = await publisher?.get(avatarCacheKey)
            if (cachedAvatar) {
              avatarUrl = cachedAvatar
            } else {
              try {
                const { uploadToR2 } = await import('../utils/r2-storage')
                const buffer = await client.downloadProfilePhoto(senderId) as Buffer
                if (buffer && buffer.length > 0) {
                  const fileName = `profile_${senderId}_${Date.now()}.jpg`
                  const r2Key = `${channel.workspaceId}/telegram/avatars/${fileName}`
                  const url = await uploadToR2(r2Key, buffer, 'image/jpeg')
                  avatarUrl = url
                  await publisher?.setex(avatarCacheKey, 2592000, url)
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
            logger.debug(`Skipping message from bot (fallback): ${chatIdValue}`)
            return
          }
          firstName = fallbackUser.firstName
          lastName = fallbackUser.lastName || undefined
          username = fallbackUser.username || undefined
          phone = (fallbackUser as Api.User).phone || undefined
        }

        await safeRedisPublish(
          publisher,
          telegramChannels.message,
          JSON.stringify({
            channelAccountId: channelAccountId,
            workspaceId: channel.workspaceId,
            chatId: chatIdValue,
            messageId: message.id,
            text: message.text || '',
            fromId: senderId,
            firstName,
            lastName,
            username,
            phone,
            avatarUrl,
            media: mediaInfo ? true : false,
            mediaInfo,
            groupedId,
            timestamp: Date.now(),
          })
        )

        logger.debug(
          `Message published to Redis: ${channelAccountId}, chatId: ${message.chatId}, text: ${message.text?.substring(0, 50)}`
        )
      } catch (error) {
        logger.error(`Error processing message event for ${channelAccountId}:`, error)
      }
    }, new NewMessage({}))

    logger.info(`Client ${channelAccountId} activated successfully with message listener`)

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
