import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { config as loadDotenv } from 'dotenv'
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
import { handleDownloadProfilePhoto } from './handlers/download-profile-photo'
import { handleSendMessage } from './handlers/send'
import { handleMarkChatRead } from './handlers/mark-read'
import { handleGetPeerInfo } from './handlers/get-peer-info'
import { activeClients, healthCheckIntervals, tempClients } from './state'
import { startConnectionManager } from './utils/connection-manager'
import { updateActivity } from './utils/connection-manager'
function loadEnvironment(): void {
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '.env'),
  ]

  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue
    loadDotenv({ path: envPath, override: false })
  }
}

loadEnvironment()
process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || "telegram"


// ✅ Validate encryption key on startup
const ENCRYPTION_KEY = process.env.TELEGRAM_ENCRYPTION_KEY
if (!ENCRYPTION_KEY) {
  logger.error('TELEGRAM_ENCRYPTION_KEY is not set!')
  logger.error('Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"')
  process.exit(1)
}

if (ENCRYPTION_KEY.length !== 64) {
  logger.error('TELEGRAM_ENCRYPTION_KEY must be 64 hex characters (32 bytes)')
  process.exit(1)
}

const SERVICE_API_KEY = process.env.TELEGRAM_SERVICE_API_KEY
if (!SERVICE_API_KEY) {
  logger.error('TELEGRAM_SERVICE_API_KEY is not set!')
  process.exit(1)
}

// ✅ Validate R2 configuration
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME

if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME) {
  logger.error('R2 configuration incomplete. Required: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME')
  process.exit(1)
}

const { subscriber, publisher } = initRedis()

const channels = telegramChannels

logger.info('Starting telegram-service...')

// ✅ Start connection manager for idle client cleanup
startConnectionManager()
logger.info('Connection manager started')

const tempCleanupInterval = startTempClientCleanup()
const server = startHttpServer({ subscriber, publisher })

// Store message handler reference for cleanup
let messageHandler: ((channel: string, message: string) => Promise<void>) | null = null
let isShuttingDown = false
let subscriptionRetryTimer: NodeJS.Timeout | null = null
let subscriptionRetryAttempt = 0
let subscriptionInProgress = false

const inboundChannels = [
  channels.send,
  channels.auth,
  channels.syncHistory,
  channels.getMe,
  channels.disconnect,
  channels.downloadMedia,
  channels.downloadProfilePhoto,
  channels.activateClient,
  channels.markRead,
  channels.getPeerInfo,
]

function scheduleInboundSubscribe(reason: string, delayMs: number = 0): void {
  if (!subscriber || isShuttingDown || subscriptionRetryTimer) return

  subscriptionRetryTimer = setTimeout(() => {
    subscriptionRetryTimer = null
    void subscribeInboundChannels(reason)
  }, delayMs)
}

async function subscribeInboundChannels(reason: string): Promise<void> {
  if (!subscriber || isShuttingDown || subscriptionInProgress) return

  if (subscriber.status !== 'ready') {
    scheduleInboundSubscribe(`redis-${subscriber.status}`, 1000)
    return
  }

  subscriptionInProgress = true
  try {
    await subscriber.subscribe(...inboundChannels)
    subscriptionRetryAttempt = 0
    logger.info(`Subscribed to all channels (${reason})`)
  } catch (error) {
    subscriptionRetryAttempt += 1
    const delay = Math.min(1000 * 2 ** Math.min(subscriptionRetryAttempt, 6), 30000)
    logger.warn(
      `Failed to subscribe (${reason}), retrying in ${delay}ms:`,
      error instanceof Error ? error.message : String(error)
    )
    scheduleInboundSubscribe('retry', delay)
  } finally {
    subscriptionInProgress = false
  }
}

if (subscriber) {
  messageHandler = async (channel: string, message: string) => {
    logger.info(`[Telegram Redis] Kelgan xabar – channel=${channel} messageLength=${message.length} (prefix Railway va Render da bir xil bo‘lishi kerak)`)
    const operation = (async () => {
      try {
        const data = JSON.parse(message)

        // ✅ Update activity for connection manager
        if (data.channelAccountId) {
          updateActivity(data.channelAccountId)
        }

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
          case channels.downloadProfilePhoto:
            await handleDownloadProfilePhoto(publisher, data)
            break
          case channels.activateClient:
            await handleActivateClient(publisher, data)
            break
          case channels.markRead:
            await handleMarkChatRead(publisher, data)
            break
          case channels.getPeerInfo:
            await handleGetPeerInfo(publisher, data)
            break
        }

      } catch (error) {
        logger.error(`Error handling ${channel}: ${error instanceof Error ? error.message : 'Unknown error'}`)
      }
    })()
    
    trackOperation(operation, channel === channels.downloadMedia ? MEDIA_OPERATION_TIMEOUT : OPERATION_TIMEOUT)
  }

  subscriber.on('message', messageHandler)
  subscriber.on('ready', () => scheduleInboundSubscribe('redis-ready'))
  subscriber.on('close', () => {
    subscriptionRetryAttempt = 0
  })
  scheduleInboundSubscribe('startup', subscriber.status === 'ready' ? 0 : 1000)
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

const activeOperations = new Set<Promise<unknown>>()
const OPERATION_TIMEOUT = 30000 // 30 seconds
const MEDIA_OPERATION_TIMEOUT = readPositiveIntegerEnv('TELEGRAM_MEDIA_OPERATION_TIMEOUT_MS', 210000)

// ✅ Track active operations with timeout
export function trackOperation<T>(operation: Promise<T>, timeoutMs: number = OPERATION_TIMEOUT): Promise<T> {
  activeOperations.add(operation)
  
  // ✅ Timeout protection - remove stuck promises
  const timeoutId = setTimeout(() => {
    if (activeOperations.has(operation)) {
      logger.warn('Operation timed out and was removed from tracking')
      activeOperations.delete(operation)
    }
  }, timeoutMs)
  
  return operation.finally(() => {
    clearTimeout(timeoutId)
    activeOperations.delete(operation)
  })
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name] ?? '')
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : fallback
}

async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return
  isShuttingDown = true
  logger.info(`Shutting down (${signal})...`)

  // ✅ Stop accepting new connections
  server.close(() => {
    logger.info('HTTP server closed (no new connections)')
  })

  // ✅ Wait for active operations to complete (max 10 seconds)
  if (activeOperations.size > 0) {
    logger.info(`Waiting for ${activeOperations.size} active operations to complete...`)
    
    const timeout = new Promise((resolve) => setTimeout(resolve, 10000))
    const allOperations = Promise.all(Array.from(activeOperations))
    
    await Promise.race([allOperations, timeout])
      .then(() => {
        if (activeOperations.size > 0) {
          logger.warn(`${activeOperations.size} operations did not complete in time`)
        } else {
          logger.info('All active operations completed')
        }
      })
      .catch((err) => {
        logger.error(`Error waiting for operations: ${err instanceof Error ? err.message : 'Unknown error'}`)
      })
  }

  // ✅ Clear intervals
  if (subscriptionRetryTimer) {
    clearTimeout(subscriptionRetryTimer)
    subscriptionRetryTimer = null
  }

  if (tempCleanupInterval) {
    clearInterval(tempCleanupInterval)
  }

  for (const [, interval] of healthCheckIntervals.entries()) {
    clearInterval(interval)
  }
  healthCheckIntervals.clear()

  // ✅ Remove message handler
  if (subscriber && messageHandler) {
    try {
      subscriber.removeListener('message', messageHandler)
    } catch (error) {
      logger.warn('Failed to remove message handler:', error)
    }
  }

  // ✅ Disconnect all clients gracefully
  logger.info(`Disconnecting ${activeClients.size} active clients...`)
  const disconnectPromises: Promise<void>[] = []
  
  for (const [id, client] of activeClients.entries()) {
    disconnectPromises.push(
      client.disconnect()
        .then(() => logger.info(`Disconnected: ${id}`))
        .catch((error) => logger.error(`Failed to disconnect ${id}:`, error))
    )
  }
  
  await Promise.allSettled(disconnectPromises)
  activeClients.clear()

  // ✅ Disconnect temp clients
  for (const [id, client] of tempClients.entries()) {
    try {
      await client.disconnect()
    } catch (error) {
      logger.error(`Failed to disconnect temp ${id}:`, error)
    }
  }
  tempClients.clear()

  // ✅ Close database connection
  await prisma.$disconnect()
  
  // ✅ Close Redis connections
  if (subscriber) {
    await subscriber.quit()
  }
  if (publisher) {
    await publisher.quit()
  }

  logger.info('Graceful shutdown complete')
  process.exit(0)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

process.on('unhandledRejection', (reason, promise) => {
  const msg = reason instanceof Error ? reason.message : String(reason)
  // TIMEOUT (GramJS update loop) – process o'chmasin, client reconnect qiladi
  if (msg === 'TIMEOUT') {
    logger.warn('Unhandled TIMEOUT (update loop), service continues')
    return
  }
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason)
})

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error)
  process.exit(1)
})
