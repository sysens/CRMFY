import { TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Api } from 'telegram'
import { API_HASH, API_ID, prisma } from '../config'
import { decryptSecret } from '../utils/crypto'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients, healthCheckIntervals } from '../state'
import { extractMediaInfo, extractSenderId } from '../utils/utils'
import type { Redis } from 'ioredis'

export interface ActivateClientData {
  channelAccountId: string
  requestId?: string
}

export async function handleActivateClient(publisher: Redis | null, data: ActivateClientData) {
  const { channelAccountId, requestId } = data

  logger.info(`Activating client for channelAccountId: ${channelAccountId}`)

  try {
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

    const sessionString = decryptSecret(channel.telegramSession.sessionString)
    if (!sessionString || sessionString.length === 0) {
      throw new Error(`Empty session string for ${channelAccountId}`)
    }

    const session = new StringSession(sessionString)
    const client = new TelegramClient(session, API_ID, API_HASH, {
      connectionRetries: 5,
    })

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

      const handleSessionTerminated = async (reason: string) => {
        if (!activeClients.has(channelAccountId)) return

        logger.warn(`Session terminated for ${channelAccountId}: ${reason}`)
        
        await prisma.channelAccount
          .update({
            where: { id: channelAccountId },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update account status:', err))
        
        await prisma.telegramSession
          .update({
            where: { channelAccountId },
            data: { status: 'disconnected' },
          })
          .catch((err) => logger.error('Failed to update session status:', err))

        await safeRedisPublish(
          publisher,
          telegramChannels.sessionTerminated,
          JSON.stringify({
            channelAccountId,
            workspaceId: channel.workspaceId,
            reason,
          })
        )

        activeClients.delete(channelAccountId)
        const interval = healthCheckIntervals.get(channelAccountId)
        if (interval) {
          clearInterval(interval)
          healthCheckIntervals.delete(channelAccountId)
        }
      }

      client.disconnected.then(() => {
        logger.warn(`Client ${channelAccountId} disconnected (promise resolved)`)
        handleSessionTerminated('client_disconnected')
      }).catch((error) => {
        const errMsg = error instanceof Error ? error.message : String(error)
        logger.error(`Client ${channelAccountId} disconnect error:`, errMsg)
        if (errMsg.includes('AUTH_KEY') || errMsg.includes('SESSION_') || errMsg.includes('401')) {
          handleSessionTerminated('disconnect_auth_error')
        }
      })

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
          logger.error(`Health check failed for ${channelAccountId}:`, errMsg)
          
          if (errMsg.includes('AUTH_KEY') || errMsg.includes('SESSION_') || errMsg.includes('401')) {
            await handleSessionTerminated('auth_error_healthcheck')
          }
        }
      }, 30 * 1000)

      healthCheckIntervals.set(channelAccountId, healthCheckInterval)

    client.addEventHandler(async (event: NewMessageEvent) => {
      try {
        logger.debug(`Event received for ${channelAccountId}`)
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
          telegramChannels.message,
          JSON.stringify({
            channelAccountId: channelAccountId,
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
  }
}
