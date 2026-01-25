import 'dotenv/config'
import { handleAuthRequest } from './handlers/auth'
import { handleActivateClient } from './handlers/activate-client'
import { initializeTelegramClients, startTempClientCleanup } from './clients'
import { prisma } from './config'
import { handleDisconnect } from './handlers/disconnect'
import { handleGetMe } from './handlers/get-me'
import { handleSyncHistory } from './handlers/history'
import { startHttpServer } from './http-server'
import { logger } from './utils/logger'
import { initRedis, telegramChannels } from './utils/redis'
import { handleDownloadMedia } from './handlers/download-media'
import { handleSendMessage } from './handlers/send'
import { activeClients, healthCheckIntervals, tempClients } from './state'

const { subscriber, publisher } = initRedis()

const channels = telegramChannels

logger.info('Starting telegram-service...')

const tempCleanupInterval = startTempClientCleanup()
const server = startHttpServer({ subscriber, publisher })

// Store message handler reference for cleanup
let messageHandler: ((channel: string, message: string) => Promise<void>) | null = null

if (subscriber) {
  subscriber.subscribe(
    channels.send,
    channels.auth,
    channels.syncHistory,
    channels.getMe,
    channels.disconnect,
    channels.downloadMedia,
    channels.activateClient,
    (err) => {
      if (err) {
        logger.error('Failed to subscribe:', err)
      } else {
        logger.info('Subscribed to all channels')
      }
    }
  )

  messageHandler = async (channel: string, message: string) => {
    try {
      const data = JSON.parse(message)

      switch (channel) {
        case channels.send:
          await handleSendMessage(publisher, data)
          break
        case channels.auth:
          await handleAuthRequest(publisher, data)
          break
        case channels.syncHistory:
          await handleSyncHistory(publisher, data)
          break
        case channels.getMe:
          await handleGetMe(publisher, data)
          break
        case channels.disconnect:
          await handleDisconnect(publisher, data)
          break
        case channels.downloadMedia:
          await handleDownloadMedia(publisher, data)
          break
        case channels.activateClient:
          await handleActivateClient(publisher, data)
          break
      }

    } catch (error) {
      logger.error(`Error handling ${channel}:`, error)
    }
  }

  subscriber.on('message', messageHandler)
} else {
  logger.warn('Subscriber not available, running in health-check-only mode')
}

if (subscriber && publisher) {
  initializeTelegramClients(publisher)
    .then(() => logger.info('All clients initialized'))
    .catch((err) => logger.error('Initialization failed:', err))
} else {
  logger.warn('Skipping Telegram client initialization (no Redis)')
}

let isShuttingDown = false

async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return
  isShuttingDown = true
  logger.info(`Shutting down (${signal})...`)

  if (tempCleanupInterval) {
    clearInterval(tempCleanupInterval)
  }

  for (const [, interval] of healthCheckIntervals.entries()) {
    clearInterval(interval)
  }
  healthCheckIntervals.clear()

  if (subscriber && messageHandler) {
    try {
      subscriber.removeListener('message', messageHandler)
    } catch (error) {
      logger.warn('Failed to remove message handler:', error)
    }
  }

  for (const [id, client] of activeClients.entries()) {
    try {
      await client.disconnect()
      logger.info(`Disconnected: ${id}`)
    } catch (error) {
      logger.error(`Failed to disconnect ${id}:`, error)
    }
  }
  activeClients.clear()

  for (const [id, client] of tempClients.entries()) {
    try {
      await client.disconnect()
    } catch (error) {
      logger.error(`Failed to disconnect temp ${id}:`, error)
    }
  }
  tempClients.clear()

  await prisma.$disconnect()
  if (subscriber) {
    await subscriber.quit()
  }
  if (publisher) {
    await publisher.quit()
  }

  server.close(() => {
    logger.info('HTTP server closed')
  })

  process.exit(0)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason)
})

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error)
  process.exit(1)
})
