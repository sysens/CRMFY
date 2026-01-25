import { Api, TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Raw } from 'telegram/events'
import { API_HASH, API_ID, prisma } from './config'
import { decryptSecret } from './utils/crypto'
import { logger } from './utils/logger'
import { safeRedisPublish, telegramChannels } from './utils/redis'
import {
  activeClients,
  healthCheckIntervals,
  tempClients,
  tempClientTimestamps,
  TEMP_CLIENT_TTL,
} from './state'
import { TelegramError } from './utils/types'
import { extractMediaInfo, extractSenderId } from './utils/utils'
import type { Redis } from 'ioredis'

export function startTempClientCleanup() {
  return setInterval(() => {
    const now = Date.now()
    for (const [sessionId, client] of tempClients.entries()) {
      const createdAt = tempClientTimestamps.get(sessionId) || 0
      const clientAge = now - createdAt
      if (clientAge > TEMP_CLIENT_TTL) {
        logger.warn(`Cleaning up stale temp client: ${sessionId}`)
        client.disconnect().catch(() => {})
        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      }
    }
  }, 5 * 60 * 1000)
}

export async function initializeTelegramClients(publisher: Redis | null) {
  const channels = await prisma.channelAccount.findMany({
    where: {
      provider: 'telegram',
      status: { in: ['active', 'connected'] },
    },
    include: {
      telegramSession: true,
    },
  })

  logger.info(`Found ${channels.length} Telegram channels`)

  for (const channel of channels) {
    try {
      if (!channel.telegramSession) {
        logger.warn(`No telegramSession for ${channel.id}, skipping`)
        continue
      }

      const encryptedSessionString = channel.telegramSession.sessionString
      const sessionString = decryptSecret(encryptedSessionString)

      if (!sessionString || sessionString.length === 0) {
        logger.error(`Empty session string after decryption for ${channel.id}`)
        continue
      }

      const session = new StringSession(sessionString)
      const client = new TelegramClient(session, API_ID, API_HASH, {
        connectionRetries: 5,
      })

      await client.connect()
      logger.info(`Connected: ${channel.id}`)

      const isAuthorized = await client.isUserAuthorized()
      if (!isAuthorized) {
        logger.warn(`Session invalid for ${channel.id}, marking as disconnected`)
        await prisma.channelAccount
          .update({
            where: { id: channel.id },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update account status:', err))
        await prisma.telegramSession
          .update({
            where: { channelAccountId: channel.id },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update session status:', err))
        try {
          await client.disconnect()
        } catch {
          // Ignore disconnect errors
        }
        continue
      }

      try {
        const me = await client.getMe()
        if (!me) {
          throw new Error('Failed to get user info')
        }
        logger.info(`Session validated for ${channel.id}, user: ${me.firstName || 'Unknown'}`)
      } catch (error) {
        logger.error(`Session validation failed for ${channel.id}:`, error)
        await prisma.channelAccount
          .update({
            where: { id: channel.id },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update account status:', err))
        await prisma.telegramSession
          .update({
            where: { channelAccountId: channel.id },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update session status:', err))
        continue
      }

        activeClients.set(channel.id, client)

          const handleSessionTerminated = async (reason: string) => {
            if (!activeClients.has(channel.id)) return
            
            logger.warn(`Session terminated for ${channel.id}: ${reason}`)
            
            await prisma.channelAccount
              .update({
                where: { id: channel.id },
                data: { status: 'disconnected' },
              })
              .catch((err) => logger.error('Failed to update account status:', err))
            
            await prisma.telegramSession
              .update({
                where: { channelAccountId: channel.id },
                data: { status: 'disconnected' },
              })
              .catch((err) => logger.error('Failed to update session status:', err))

            await safeRedisPublish(
              publisher,
              telegramChannels.sessionTerminated,
              JSON.stringify({
                channelAccountId: channel.id,
                workspaceId: channel.workspaceId,
                reason,
              })
            )

            activeClients.delete(channel.id)
            const interval = healthCheckIntervals.get(channel.id)
            if (interval) {
              clearInterval(interval)
              healthCheckIntervals.delete(channel.id)
            }
          }

          client.disconnected.then(() => {
            logger.warn(`Client ${channel.id} disconnected (promise resolved)`)
            handleSessionTerminated('client_disconnected')
          }).catch((error) => {
            const errMsg = error instanceof Error ? error.message : String(error)
            logger.error(`Client ${channel.id} disconnect error:`, errMsg)
            if (errMsg.includes('AUTH_KEY') || errMsg.includes('SESSION_') || errMsg.includes('401')) {
              handleSessionTerminated('disconnect_auth_error')
            }
          })

          client.addEventHandler(async (update: Api.TypeUpdate) => {
            try {
              if (update instanceof Api.UpdateUserStatus) {
                return
              }

              if (update.className === 'UpdateServiceNotification') {
                const svcUpdate = update as Api.UpdateServiceNotification
                logger.info(`Service notification for ${channel.id}: ${svcUpdate.message}`)
                if (svcUpdate.type?.includes('AUTH') || svcUpdate.message?.toLowerCase().includes('session')) {
                  await handleSessionTerminated('service_notification')
                }
                return
              }
            } catch (error) {
              logger.error(`Error handling raw update for ${channel.id}:`, error)
            }
          }, new Raw({}))

          const healthCheckInterval = setInterval(async () => {
            try {
              if (!activeClients.has(channel.id)) {
                clearInterval(healthCheckInterval)
                healthCheckIntervals.delete(channel.id)
                return
              }

              const currentClient = activeClients.get(channel.id)
              if (!currentClient) {
                clearInterval(healthCheckInterval)
                healthCheckIntervals.delete(channel.id)
                return
              }

              if (!currentClient.connected) {
                logger.warn(`Client ${channel.id} disconnected, attempting reconnect...`)
                try {
                  await currentClient.connect()
                } catch (error) {
                  logger.error(`Failed to reconnect client ${channel.id}:`, error)
                  const errMsg = error instanceof Error ? error.message : String(error)
                  if (errMsg.includes('AUTH_KEY') || errMsg.includes('SESSION_') || errMsg.includes('401')) {
                    await handleSessionTerminated('auth_error_reconnect')
                    return
                  }
                }
              }

              const stillAuthorized = await currentClient.isUserAuthorized()
              if (!stillAuthorized) {
                await handleSessionTerminated('session_revoked')
              }
            } catch (error) {
              const errMsg = error instanceof Error ? error.message : String(error)
              logger.error(`Health check failed for ${channel.id}:`, errMsg)
              
              if (errMsg.includes('AUTH_KEY') || errMsg.includes('SESSION_') || errMsg.includes('401')) {
                await handleSessionTerminated('auth_error_healthcheck')
              }
            }
          }, 30 * 1000)

          healthCheckIntervals.set(channel.id, healthCheckInterval)

        client.addEventHandler(async (event: NewMessageEvent) => {
        try {
          logger.debug(`Event received for ${channel.id}`)
          const message = event.message

          const chat = await message.getChat().catch((error) => {
            logger.error(`Failed to get chat for message ${message.id}:`, error)
            return null
          })
          if (!chat) {
            logger.warn(`Could not get chat for message ${message.id}`)
            return
          }

          if (chat.className !== 'User') {
            logger.debug(`Ignoring non-user chat: ${chat.className}`)
            return
          }

          const senderId = extractSenderId(message as Api.Message)
          const mediaInfo = extractMediaInfo(message as Api.Message)

          await safeRedisPublish(
            publisher,
            'telegram:message',
            JSON.stringify({
              channelAccountId: channel.id,
              workspaceId: channel.workspaceId,
              chatId: message.chatId?.toString(),
              messageId: message.id,
              text: message.text || '',
              fromId: senderId,
              media: mediaInfo ? true : false,
              mediaInfo,
              timestamp: Date.now(),
            })
          )

          logger.debug(
            `Message published to Redis: ${channel.id}, chatId: ${message.chatId}, text: ${message.text?.substring(0, 50)}`
          )
        } catch (error) {
          logger.error(`Error processing message event for ${channel.id}:`, error)
        }
      }, new NewMessage({}))
    } catch (error) {
      const telegramError = error as TelegramError
      logger.error(`Failed to connect ${channel.id}:`, error)

      if (
        telegramError?.message?.includes('AUTH_KEY') ||
        telegramError?.message?.includes('SESSION_') ||
        telegramError?.code === 401
      ) {
        logger.warn(`Auth error for ${channel.id}, marking as disconnected`)
        await prisma.channelAccount
          .update({
            where: { id: channel.id },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update account status:', err))

        await prisma.telegramSession
          .update({
            where: { channelAccountId: channel.id },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update session status:', err))
      }
    }
  }
}
