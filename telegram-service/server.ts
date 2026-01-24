import 'dotenv/config'
import { TelegramClient, Api } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Redis } from 'ioredis'
import { PrismaClient } from '@prisma/client'
import * as http from 'http'
import * as crypto from 'crypto'
import bigInt from 'big-integer'

// Simple logger for telegram-service
const logger = {
  info: (message: string, ...args: unknown[]) => console.log(`[INFO] ${message}`, ...args),
  warn: (message: string, ...args: unknown[]) => console.warn(`[WARN] ${message}`, ...args),
  error: (message: string, ...args: unknown[]) => console.error(`[ERROR] ${message}`, ...args),
  debug: (message: string, ...args: unknown[]) => {
    if (process.env.DEBUG === 'true') {
      console.log(`[DEBUG] ${message}`, ...args)
    }
  },
}

interface TelegramError extends Error {
  code?: number
  message: string
}

interface AuthRequestData {
  action: 'create-client' | 'send-code' | 'sign-in' | 'sign-in-2fa'
  sessionId: string
  phone?: string
  code?: string
  password?: string
  phoneCodeHash?: string
  sessionString?: string
}

interface SendMessageData {
  channelAccountId: string
  chatId: string
  text: string
  messageId: string
  media?: { url: string }
}

interface SyncHistoryData {
  channelAccountId: string
  workspaceId: string
  chatId: string
  limit?: number
}

interface GetMeData {
  channelAccountId: string
  requestId: string
}

interface DisconnectData {
  channelAccountId: string
}

interface DownloadMediaData {
  channelAccountId: string
  fileId: string
  requestId: string
}

interface MediaInfo {
  fileId: string
  mimeType?: string
  fileName?: string
}

const prisma = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
})

// Decrypt function (same as in main app)
function decryptSecret(payload: string): string {
  if (!payload) return ""
  
  const secret = process.env.SESSION_SECRET
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET is required and must be at least 16 characters")
  }
  const key = crypto.createHash("sha256").update(secret).digest()
  
  const parts = payload.split(":")
  
  // New format: v1:iv:tag:data
  if (parts.length === 4 && parts[0]?.startsWith("v")) {
    const [, ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64) return payload
    
    try {
      const iv = Buffer.from(ivB64, "base64")
      const tag = Buffer.from(tagB64, "base64")
      const encrypted = Buffer.from(dataB64, "base64")
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
      return decrypted.toString("utf8")
    } catch (err) {
      logger.error('Decryption failed:', err)
      return payload
    }
  }
  
  // Old format: iv:tag:data
  if (parts.length === 3) {
    const [ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64) return payload
    
    try {
      const iv = Buffer.from(ivB64, "base64")
      const tag = Buffer.from(tagB64, "base64")
      const encrypted = Buffer.from(dataB64, "base64")
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
      return decrypted.toString("utf8")
    } catch (err) {
      logger.error('Decryption failed:', err)
      return payload
    }
  }
  
  return payload
}

let subscriber: Redis | null = null
let publisher: Redis | null = null

function createRedisConnection(isSubscriber: boolean): Redis {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    throw new Error('REDIS_URL environment variable is not set')
  }

  const redis = new Redis(redisUrl, {
    tls: redisUrl.includes('upstash.io') ? { rejectUnauthorized: false } : 
         redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      if (times > 10) {
        logger.error(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} max retries reached`)
        return null // Stop retrying
      }
      const delay = Math.min(times * 100, 3000)
      return delay
    },
    reconnectOnError: (err) => {
      const targetError = 'READONLY'
      if (err.message.includes(targetError)) {
        return true // Reconnect on READONLY error
      }
      return false
    },
    enableReadyCheck: true,
    lazyConnect: false,
  })

  redis.on('error', (err) => {
    logger.error(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} error:`, err.message)
  })

  redis.on('connect', () => {
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connected`)
  })

  redis.on('ready', () => {
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} ready`)
  })

  redis.on('close', () => {
    logger.warn(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connection closed`)
  })

  redis.on('reconnecting', () => {
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} reconnecting...`)
  })

  return redis
}

try {
  // Subscriber for receiving messages
  subscriber = createRedisConnection(true)
  
  // Publisher for sending messages
  publisher = createRedisConnection(false)
} catch (error) {
  logger.error('Failed to initialize Redis:', error)
  subscriber = null
  publisher = null
}

// Validate environment variables
const API_ID_STR = process.env.TELEGRAM_API_ID
const API_HASH_ENV = process.env.TELEGRAM_API_HASH

if (!API_ID_STR || !API_HASH_ENV) {
  logger.error('TELEGRAM_API_ID or TELEGRAM_API_HASH not set in environment variables')
  process.exit(1)
}

const API_ID = parseInt(API_ID_STR, 10)
if (isNaN(API_ID)) {
  logger.error(`Invalid TELEGRAM_API_ID: ${API_ID_STR}`)
  process.exit(1)
}

const API_HASH: string = API_HASH_ENV

const activeClients = new Map<string, TelegramClient>()
const tempClients = new Map<string, TelegramClient>() // For auth flow
const healthCheckIntervals = new Map<string, NodeJS.Timeout>() // Track health check intervals
const TEMP_CLIENT_TTL = 10 * 60 * 1000 // 10 minutes

const tempClientTimestamps = new Map<string, number>()

setInterval(() => {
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

logger.info('Starting telegram-service...')

// Helper function for safe Redis publish
async function safeRedisPublish(channel: string, message: string) {
  if (publisher) {
    try {
      await publisher.publish(channel, message)
    } catch (error) {
      logger.error(`Failed to publish to ${channel}:`, error)
    }
  } else {
    logger.warn(`Cannot publish to ${channel}: Publisher not connected`)
  }
}

// ============================================
// CLIENT INITIALIZATION
// ============================================

async function initializeTelegramClients() {
  const channels = await prisma.channelAccount.findMany({
    where: {
      provider: 'telegram',
      status: { in: ['active', 'connected'] },
    },
    include: {
      telegramSession: true
    }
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
      
      // Check if session is still valid
      const isAuthorized = await client.isUserAuthorized()
      if (!isAuthorized) {
        logger.warn(`Session invalid for ${channel.id}, marking as disconnected`)
        await prisma.channelAccount.update({
          where: { id: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => logger.error('Failed to update account status:', err))
        await prisma.telegramSession.update({
          where: { channelAccountId: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => logger.error('Failed to update session status:', err))
        // Clean up client connection
        try {
          await client.disconnect()
        } catch {
          // Ignore disconnect errors
        }
        continue
      }
      
      // Verify session by getting user info
      try {
        const me = await client.getMe()
        if (!me) {
          throw new Error('Failed to get user info')
        }
        logger.info(`Session validated for ${channel.id}, user: ${me.firstName || 'Unknown'}`)
      } catch (error) {
        logger.error(`Session validation failed for ${channel.id}:`, error)
        await prisma.channelAccount.update({
          where: { id: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => logger.error('Failed to update account status:', err))
        await prisma.telegramSession.update({
          where: { channelAccountId: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => logger.error('Failed to update session status:', err))
        continue
      }
      
      activeClients.set(channel.id, client)
      
      // Setup connection health check with cleanup tracking
      const healthCheckInterval = setInterval(async () => {
        try {
          // Check if client still exists in activeClients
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
            }
          }
          
          const isAuthorized = await currentClient.isUserAuthorized()
          if (!isAuthorized) {
            logger.warn(`Client ${channel.id} session invalid, marking as disconnected`)
            await prisma.channelAccount.update({
              where: { id: channel.id },
              data: { status: 'disconnected' }
            }).catch(err => logger.error('Failed to update account status:', err))
            await prisma.telegramSession.update({
              where: { channelAccountId: channel.id },
              data: { status: 'disconnected' }
            }).catch(err => logger.error('Failed to update session status:', err))
            activeClients.delete(channel.id)
            clearInterval(healthCheckInterval)
            healthCheckIntervals.delete(channel.id)
          }
        } catch (error) {
          logger.error(`Health check failed for ${channel.id}:`, error)
          // If client is no longer valid, clean up
          if (!activeClients.has(channel.id)) {
            clearInterval(healthCheckInterval)
            healthCheckIntervals.delete(channel.id)
          }
        }
      }, 5 * 60 * 1000) // Check every 5 minutes
      
      healthCheckIntervals.set(channel.id, healthCheckInterval)

      // Listen for new messages
      client.addEventHandler(async (event: NewMessageEvent) => {
        try {
          logger.debug(`Event received for ${channel.id}`)
          const message = event.message
          
          // Get chat to check if it's a user chat
          const chat = await message.getChat().catch((error) => {
            logger.error(`Failed to get chat for message ${message.id}:`, error)
            return null
          })
          if (!chat) {
            logger.warn(`Could not get chat for message ${message.id}`)
            return
          }
          
          // Only process user chats (not groups or channels)
          if (chat.className !== 'User') {
            logger.debug(`Ignoring non-user chat: ${chat.className}`)
            return
          }
        
        // Extract sender ID safely
        let senderId: string | undefined
        if (message.fromId) {
          if ('userId' in message.fromId) {
            senderId = message.fromId.userId?.toString()
          } else if ('channelId' in message.fromId) {
            senderId = message.fromId.channelId?.toString()
          } else if ('chatId' in message.fromId) {
            senderId = message.fromId.chatId?.toString()
          }
        }
        
          // Extract media info for later download
          let mediaInfo: MediaInfo | undefined
          if (message.media) {
            if (message.media instanceof Api.MessageMediaDocument) {
              const doc = message.media.document
              if (doc instanceof Api.Document) {
                const fileName = doc.attributes?.find((attr): attr is Api.DocumentAttributeFilename => 
                  attr instanceof Api.DocumentAttributeFilename
                )?.fileName
                mediaInfo = {
                  fileId: `${doc.id.toString()}_${doc.accessHash.toString()}_${doc.fileReference.toString('base64')}`,
                  mimeType: doc.mimeType,
                  fileName: fileName || `document_${doc.id.toString()}`,
                }
              }
            } else if (message.media instanceof Api.MessageMediaPhoto) {
              const photo = message.media.photo
              if (photo instanceof Api.Photo) {
                mediaInfo = {
                  fileId: `photo_${photo.id.toString()}_${photo.accessHash.toString()}_${photo.fileReference.toString('base64')}`,
                  mimeType: 'image/jpeg',
                  fileName: `photo_${photo.id.toString()}.jpg`,
                }
              }
            }
          }

          // Send to main app via Redis
          await safeRedisPublish('telegram:message', JSON.stringify({
            channelAccountId: channel.id,
            workspaceId: channel.workspaceId,
            chatId: message.chatId?.toString(),
            messageId: message.id,
            text: message.text || '',
            fromId: senderId,
            media: mediaInfo ? true : false,
            mediaInfo,
            timestamp: Date.now(),
          }))
        
          logger.debug(`Message published to Redis: ${channel.id}, chatId: ${message.chatId}, text: ${message.text?.substring(0, 50)}`)
        } catch (error) {
          logger.error(`Error processing message event for ${channel.id}:`, error)
        }
      }, new NewMessage({}))

    } catch (error) {
      const telegramError = error as TelegramError
      logger.error(`Failed to connect ${channel.id}:`, error)
      
      // Check if it's an auth error
      if (telegramError?.message?.includes('AUTH_KEY') || 
          telegramError?.message?.includes('SESSION_') || 
          telegramError?.code === 401) {
        logger.warn(`Auth error for ${channel.id}, marking as disconnected`)
        await prisma.channelAccount.update({
          where: { id: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => logger.error('Failed to update account status:', err))
        
        await prisma.telegramSession.update({
          where: { channelAccountId: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => logger.error('Failed to update session status:', err))
      }
    }
  }
}

// ============================================
// AUTHENTICATION FUNCTIONS
// ============================================

// Map to track ongoing auth requests to prevent concurrency issues
const ongoingAuthRequests = new Set<string>()

async function handleAuthRequest(data: AuthRequestData) {
  const { action, sessionId, phone, code, password } = data

  const requestKey = `${sessionId}:${action}`
  if (ongoingAuthRequests.has(requestKey)) {
    logger.warn(`Auth request already in progress: ${requestKey}, skipping`)
    return
  }
  ongoingAuthRequests.add(requestKey)

  logger.info(`Auth request: ${action} for session ${sessionId}`)

  try {
    if (action === 'create-client') {
      // Create new client for auth
      const session = new StringSession('')
      const client = new TelegramClient(session, API_ID, API_HASH, {
        connectionRetries: 5,
      })
      
      await client.connect()
      tempClients.set(sessionId, client)
      tempClientTimestamps.set(sessionId, Date.now())
      
      logger.info(`Client created and stored for session ${sessionId}, tempClients size: ${tempClients.size}`)
      
      await safeRedisPublish('telegram:auth-response', JSON.stringify({
        sessionId,
        success: true,
        action: 'client-created',
      }))
      
    } else if (action === 'send-code') {
      logger.info(`Looking for client with sessionId: ${sessionId}, available sessions: ${Array.from(tempClients.keys()).join(', ')}`)
      
      const client = tempClients.get(sessionId)
      if (!client) {
        throw new Error(`Client not found for session: ${sessionId}`)
      }
      if (!phone) {
        throw new Error('Phone number is required')
      }
      
      try {
        logger.info(`Sending code to phone: ${phone}`)
        const result = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone)
        const phoneCodeHash = result.phoneCodeHash
        
        if (!phoneCodeHash) {
          throw new Error('phoneCodeHash not received from Telegram')
        }
        
        logger.info(`Code sent successfully, phoneCodeHash received`)
        
        await safeRedisPublish('telegram:auth-response', JSON.stringify({
          sessionId,
          success: true,
          action: 'code-sent',
          phoneCodeHash,
        }))
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Failed to send code'
        logger.error(`Send code error for ${sessionId}:`, errorMessage)
        throw error
      }
      
    } else if (action === 'sign-in') {
      const client = tempClients.get(sessionId)
      if (!client) {
        throw new Error('Client not found for session')
      }
      if (!phone || !code || !data.phoneCodeHash) {
        throw new Error('Phone, code, and phoneCodeHash are required')
      }
      
      try {
        await client.invoke(
          new Api.auth.SignIn({
            phoneNumber: phone,
            phoneCodeHash: data.phoneCodeHash,
            phoneCode: code,
          })
        )
        
        const sessionString = (client.session as StringSession).save()
        
        if (!sessionString) {
          throw new Error('Failed to save session string')
        }
        
        await safeRedisPublish('telegram:auth-response', JSON.stringify({
          sessionId,
          success: true,
          action: 'signed-in',
          sessionString,
        }))
        
        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      } catch (error) {
        const telegramError = error as TelegramError
        const errorMessage = error instanceof Error ? error.message : 'Failed to sign in'
        
        // Check for specific Telegram errors
        if (telegramError?.message?.includes('SESSION_PASSWORD_NEEDED')) {
          const sessionString = (client.session as StringSession).save()
          await safeRedisPublish('telegram:auth-response', JSON.stringify({
            sessionId,
            success: false,
            action: 'sign-in',
            error: 'SESSION_PASSWORD_NEEDED',
            sessionString,
          }))
          return
        }

        
        logger.error(`Sign in error for ${sessionId}:`, errorMessage)
        throw error
      }
      
    } else if (action === 'sign-in-2fa') {
      let client = tempClients.get(sessionId)
      if (!password) {
        throw new Error('Password is required')
      }

      if (!client && data.sessionString) {
        const session = new StringSession(data.sessionString)
        client = new TelegramClient(session, API_ID, API_HASH, {
          connectionRetries: 5,
        })
        await client.connect()
        tempClients.set(sessionId, client)
        tempClientTimestamps.set(sessionId, Date.now())
      }

      if (!client) {
        throw new Error('Client not found for session')
      }

      if (!client.connected) {
        await client.connect()
      }

      // Check if already authorized (maybe they logged in elsewhere or previous attempt succeeded)
      const checkAuthorization = async (c: TelegramClient) => {
        try {
          const isAuthorized = await c.isUserAuthorized()
          if (isAuthorized) return true
          
          // Fallback check with getMe()
          const me = await c.getMe().catch(() => null)
          return !!me
        } catch {
          return false
        }
      }

      const isAuthorized = await checkAuthorization(client)
      if (isAuthorized) {
        logger.info(`Session ${sessionId} already authorized, skipping sign in`)
        const sessionString = (client.session as StringSession).save()
        await safeRedisPublish('telegram:auth-response', JSON.stringify({
          sessionId,
          success: true,
          action: 'signed-in',
          sessionString,
        }))
        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
        return
      }

      const attemptSignIn = async (clientToUse: TelegramClient) => {
        await clientToUse.signInWithPassword(
          { apiId: API_ID, apiHash: API_HASH },
          {
            password: async () => password,
            onError: (err: Error) => {
              throw err
            },
          }
        )

        const sessionString = (clientToUse.session as StringSession).save()
        if (!sessionString) {
          throw new Error('Failed to save session string')
        }

        return sessionString
      }

      try {
        const sessionString = await attemptSignIn(client)

        await safeRedisPublish('telegram:auth-response', JSON.stringify({
          sessionId,
          success: true,
          action: 'signed-in',
          sessionString,
        }))

        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Invalid 2FA password'
        
        // If AUTH_KEY_UNREGISTERED, try to create a new client and check if it works
        if (errorMessage.includes('AUTH_KEY_UNREGISTERED') && data.sessionString) {
          logger.warn(`Auth key unregistered for ${sessionId}, attempting recovery with fresh connection`)
          const session = new StringSession(data.sessionString)
          const retryClient = new TelegramClient(session, API_ID, API_HASH, {
            connectionRetries: 5,
          })
          await retryClient.connect()
          
          // Check again if authorized
          const retryAuthorized = await retryClient.isUserAuthorized().catch(() => false)
          if (retryAuthorized) {
            const sessionString = (retryClient.session as StringSession).save()
            await safeRedisPublish('telegram:auth-response', JSON.stringify({
              sessionId,
              success: true,
              action: 'signed-in',
              sessionString,
            }))
            tempClients.delete(sessionId)
            tempClientTimestamps.delete(sessionId)
            return
          }

          // If still not authorized, try signing in again with the new connection
          try {
            const sessionString = await attemptSignIn(retryClient)
            await safeRedisPublish('telegram:auth-response', JSON.stringify({
              sessionId,
              success: true,
              action: 'signed-in',
              sessionString,
            }))
            tempClients.delete(sessionId)
            tempClientTimestamps.delete(sessionId)
            return
          } catch (retryError) {
            const retryErrorMessage = retryError instanceof Error ? retryError.message : 'Retry failed'
            logger.error(`Retry 2FA sign in failed for ${sessionId}:`, retryErrorMessage)
            throw retryError
          }
        }

        logger.error(`2FA sign in error for ${sessionId}:`, errorMessage)
        throw error
      }
    } else {
      throw new Error(`Unknown action: ${action}`)
    }
    
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`Auth request error for ${sessionId} (${action}):`, errorMessage)
    
    await safeRedisPublish('telegram:auth-response', JSON.stringify({
      sessionId,
      success: false,
      action,
      error: errorMessage,
    }))
  } finally {
    ongoingAuthRequests.delete(requestKey)
  }
}

// ============================================
// MESSAGE SENDING
// ============================================

async function handleSendMessage(data: SendMessageData) {
  const { channelAccountId, chatId, text, messageId, media } = data
  
  try {
    // Validate chatId
    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error(`Invalid chatId: ${chatId}`)
    }
    
    // Validate text (required for text messages, optional for media with caption)
    if (!media && (!text || typeof text !== 'string' || text.trim().length === 0)) {
      throw new Error('Message text is required for text messages')
    }
    
    // Validate text length (Telegram limit is 4096 characters)
    const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
    if (text && text.length > MAX_TELEGRAM_MESSAGE_LENGTH) {
      throw new Error(`Message text too long: ${text.length} characters (max ${MAX_TELEGRAM_MESSAGE_LENGTH})`)
    }
    
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }
    
    // Check if client is connected
    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected, attempting reconnect...`)
      try {
        await client.connect()
      } catch (error) {
        throw new Error(`Failed to connect client: ${error instanceof Error ? error.message : 'Unknown error'}`)
      }
    }

    // Convert chatId to proper format (Telegram API expects string or number, not BigInt)
    // Telegram chatId can be positive (user) or negative (group/channel)
    let normalizedChatId: string | number
    if (typeof chatId === 'string') {
      const parsed = parseInt(chatId, 10)
      if (!isNaN(parsed)) {
        normalizedChatId = parsed
      } else {
        normalizedChatId = chatId
      }
    } else {
      normalizedChatId = chatId
    }

    let result
    if (media) {
      // Send media message
      result = await client.sendFile(normalizedChatId, {
        file: media.url,
        caption: text,
      })
    } else {
      // Send text message
      result = await client.sendMessage(normalizedChatId, { message: text })
    }
    
    await safeRedisPublish('telegram:sent', JSON.stringify({
      messageId,
      success: true,
      externalMessageId: result.id,
      timestamp: Date.now(),
    }))
    
    logger.info(`Message sent: ${channelAccountId} -> ${chatId} (externalId: ${result.id})`)
  } catch (error) {
    const telegramError = error as TelegramError
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`Failed to send message ${channelAccountId} -> ${chatId}:`, errorMessage)
    
    // Check if it's an auth error
    if (telegramError?.message?.includes('AUTH_KEY') || 
        telegramError?.message?.includes('SESSION_') || 
        telegramError?.code === 401) {
      logger.warn(`Auth error for ${channelAccountId}, marking as disconnected`)
      
      await prisma.channelAccount.update({
        where: { id: channelAccountId },
        data: { status: 'disconnected' }
      }).catch(err => logger.error('Failed to update account status:', err))
      
      await prisma.telegramSession.update({
        where: { channelAccountId },
        data: { status: 'disconnected' }
      }).catch(err => logger.error('Failed to update session status:', err))
      
      // Remove from active clients and cleanup
      activeClients.delete(channelAccountId)
      
      // Clear health check interval
      const interval = healthCheckIntervals.get(channelAccountId)
      if (interval) {
        clearInterval(interval)
        healthCheckIntervals.delete(channelAccountId)
      }
    }
    
    await safeRedisPublish('telegram:sent', JSON.stringify({
      messageId,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: Date.now(),
    }))
  }
}

// ============================================
// HISTORY SYNC
// ============================================

async function handleSyncHistory(data: SyncHistoryData) {
  const { channelAccountId, workspaceId, chatId, limit = 100 } = data
  
  try {
    // Validate inputs
    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error(`Invalid chatId: ${chatId}`)
    }
    
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }
    
    // Check if client is connected
    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected for history sync, attempting reconnect...`)
      try {
        await client.connect()
      } catch (error) {
        throw new Error(`Failed to connect client: ${error instanceof Error ? error.message : 'Unknown error'}`)
      }
    }

    // Normalize chatId (Telegram API expects string or number)
    let normalizedChatId: string | number
    if (typeof chatId === 'string') {
      const parsed = parseInt(chatId, 10)
      if (!isNaN(parsed)) {
        normalizedChatId = parsed
      } else {
        normalizedChatId = chatId
      }
    } else {
      normalizedChatId = chatId
    }
    
    const messages = await client.getMessages(normalizedChatId, { limit })
    
    // Send messages in batches with delay to avoid concurrent processing
    const batchSize = 10
    for (let i = 0; i < messages.length; i += batchSize) {
      const batch = messages.slice(i, i + batchSize)
      
      for (const message of batch) {
        if (message.message || message.media) {
          // Extract sender ID safely
          let senderId: string | undefined
          if (message.fromId) {
            if ('userId' in message.fromId) {
              senderId = message.fromId.userId?.toString()
            } else if ('channelId' in message.fromId) {
              senderId = message.fromId.channelId?.toString()
            } else if ('chatId' in message.fromId) {
              senderId = message.fromId.chatId?.toString()
            }
          }
          
          // Extract media info for history sync
          let mediaInfo: MediaInfo | undefined
          if (message.media) {
            if (message.media instanceof Api.MessageMediaDocument) {
              const doc = message.media.document
              if (doc instanceof Api.Document) {
                const fileName = doc.attributes?.find((attr): attr is Api.DocumentAttributeFilename => 
                  attr instanceof Api.DocumentAttributeFilename
                )?.fileName
                mediaInfo = {
                  fileId: `${doc.id.toString()}_${doc.accessHash.toString()}_${doc.fileReference.toString('base64')}`,
                  mimeType: doc.mimeType,
                  fileName: fileName || `document_${doc.id.toString()}`,
                }
              }
            } else if (message.media instanceof Api.MessageMediaPhoto) {
              const photo = message.media.photo
              if (photo instanceof Api.Photo) {
                mediaInfo = {
                  fileId: `photo_${photo.id.toString()}_${photo.accessHash.toString()}_${photo.fileReference.toString('base64')}`,
                  mimeType: 'image/jpeg',
                  fileName: `photo_${photo.id.toString()}.jpg`,
                }
              }
            }
          }
          
          await safeRedisPublish('telegram:message', JSON.stringify({
            channelAccountId,
            workspaceId,
            chatId: message.chatId?.toString(),
            messageId: message.id,
            text: message.message || '',
            fromId: senderId,
            media: message.media ? true : false,
            mediaInfo,
            timestamp: message.date * 1000,
            isHistory: true,
          }))
        }
      }
      
      // Small delay between batches
      if (i + batchSize < messages.length) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    
    await safeRedisPublish('telegram:sync-complete', JSON.stringify({
      channelAccountId,
      chatId,
      count: messages.length,
      success: true,
    }))
    
    logger.info(`History synced: ${messages.length} messages`)
  } catch (error) {
    logger.error('Failed to sync history:', error)
    
    await safeRedisPublish('telegram:sync-complete', JSON.stringify({
      channelAccountId,
      chatId,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }))
  }
}

// ============================================
// GET USER INFO
// ============================================

async function handleGetMe(data: GetMeData) {
  const { channelAccountId, requestId } = data
  
  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    const me = await client.getMe() as Api.User
    
    await safeRedisPublish('telegram:user-info', JSON.stringify({
      requestId,
      success: true,
      user: {
        id: me.id.toString(),
        firstName: me.firstName,
        lastName: me.lastName,
        username: me.username,
        phone: me.phone,
      },
    }))
    
  } catch (error) {
    await safeRedisPublish('telegram:user-info', JSON.stringify({
      requestId,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }))
  }
}

// ============================================
// DISCONNECT CLIENT
// ============================================

async function handleDisconnect(data: DisconnectData) {
  const { channelAccountId } = data
  
  try {
    const client = activeClients.get(channelAccountId)
    if (client) {
      // Remove event handlers before disconnecting
      try {
        // TelegramClient doesn't have removeAllHandlers, but disconnect should clean up
        await client.disconnect()
      } catch (error) {
        logger.warn(`Error during client disconnect for ${channelAccountId}:`, error)
      }
      
      activeClients.delete(channelAccountId)
      
      // Clear health check interval
      const interval = healthCheckIntervals.get(channelAccountId)
      if (interval) {
        clearInterval(interval)
        healthCheckIntervals.delete(channelAccountId)
      }
      
      logger.info(`Disconnected: ${channelAccountId}`)
    }
    
    await safeRedisPublish('telegram:disconnect-response', JSON.stringify({
      channelAccountId,
      success: true,
    }))
    
  } catch (error) {
    await safeRedisPublish('telegram:disconnect-response', JSON.stringify({
      channelAccountId,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }))
  }
}

async function handleDownloadMedia(data: DownloadMediaData) {
  const { channelAccountId, fileId, requestId } = data
  
  const MAX_RETRIES = 3
  let lastError: Error | null = null
  
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const client = activeClients.get(channelAccountId)
      if (!client) {
        throw new Error(`Client not found: ${channelAccountId}`)
      }
      
      // Check if client is connected
      if (!client.connected) {
        logger.warn(`Client ${channelAccountId} not connected, attempting reconnect...`)
        await client.connect()
      }

    let buffer: Buffer
    let fileName: string
    let mimeType: string
    
    const isPhoto = fileId.startsWith('photo_')
    const cleanFileId = isPhoto ? fileId.replace('photo_', '') : fileId
    const parts = cleanFileId.split('_')
    
    if (parts.length < 3) {
      throw new Error(`Invalid fileId format: ${fileId}`)
    }

    const [idStr, accessHashStr, fileRefBase64] = parts

    // Validate and convert BigInt values
    let id: bigInt.BigInteger
    let accessHash: bigInt.BigInteger
    let fileReference: Buffer
    
    try {
      id = bigInt(idStr)
      accessHash = bigInt(accessHashStr)
      fileReference = Buffer.from(fileRefBase64, 'base64')
      
      if (!id || !accessHash || fileReference.length === 0) {
        throw new Error('Invalid BigInt conversion or empty file reference')
      }
    } catch (error) {
      throw new Error(`Invalid fileId format: ${fileId} - ${error instanceof Error ? error.message : 'Unknown error'}`)
    }

    const MAX_FILE_SIZE = 100 * 1024 * 1024 // 100MB limit

    if (isPhoto) {
      buffer = await client.downloadFile(
        new Api.InputPhotoFileLocation({
          id,
          accessHash,
          fileReference,
          thumbSize: 'y',
        }),
        { dcId: undefined }
      ) as Buffer
      
      if (buffer.length > MAX_FILE_SIZE) {
        throw new Error(`Photo file too large: ${buffer.length} bytes`)
      }
      
      fileName = `photo_${idStr}.jpg`
      mimeType = 'image/jpeg'
    } else {
      buffer = await client.downloadFile(
        new Api.InputDocumentFileLocation({
          id,
          accessHash,
          fileReference,
          thumbSize: '',
        }),
        { dcId: undefined }
      ) as Buffer
      
      if (buffer.length > MAX_FILE_SIZE) {
        throw new Error(`Document file too large: ${buffer.length} bytes`)
      }
      
      // Default filename for documents
      fileName = `document_${idStr}`
      mimeType = 'application/octet-stream'
    }

    if (publisher) {
      await publisher.setex(
        `telegram:media-response:${requestId}`,
        120,
        JSON.stringify({
          success: true,
          buffer: Buffer.from(buffer).toString('base64'),
          fileName,
          mimeType,
        })
      )
    }
    
      logger.info(`Media downloaded: ${fileId} (${fileName}, ${buffer.length} bytes)`)
      return // Success, exit retry loop
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error')
      const errorMessage = lastError.message
      
      // Check for file reference expiry - don't retry
      if (errorMessage.includes('FILE_REFERENCE') || errorMessage.includes('FILE_REFERENCE_EXPIRED')) {
        logger.warn(`File reference expired for ${fileId}, cannot retry`)
        break
      }
      
      // Check for auth errors - don't retry
      if (errorMessage.includes('AUTH_KEY') || errorMessage.includes('SESSION_') || errorMessage.includes('401')) {
        logger.warn(`Auth error for ${fileId}, cannot retry`)
        break
      }
      
      if (attempt < MAX_RETRIES) {
        const delay = attempt * 1000 // Exponential backoff: 1s, 2s, 3s
        logger.warn(`Download attempt ${attempt} failed for ${fileId}, retrying in ${delay}ms...`)
        await new Promise(resolve => setTimeout(resolve, delay))
      } else {
        logger.error(`Failed to download media ${fileId} after ${MAX_RETRIES} attempts:`, errorMessage)
      }
    }
  }
  
  // If we get here, all retries failed
  const errorMessage = lastError?.message || 'Unknown error'
  if (publisher) {
    await publisher.setex(
      `telegram:media-response:${requestId}`,
      120,
      JSON.stringify({
        success: false,
        error: errorMessage,
      })
    )
  }
}

// ============================================
// HTTP SERVER - Start first for health checks
// ============================================

const server = http.createServer((req: http.IncomingMessage, res: http.ServerResponse) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ 
      status: 'ok', 
      service: 'telegram',
      redisConnected: subscriber !== null && publisher !== null,
      activeClients: activeClients.size,
      tempClients: tempClients.size,
    }))
  } else if (req.url === '/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      activeClients: activeClients.size,
      tempClients: tempClients.size,
      clients: Array.from(activeClients.keys()),
    }))
  } else {
    res.writeHead(404)
    res.end()
  }
})

const PORT = process.env.PORT || 3002
server.listen(PORT, () => {
  logger.info(`HTTP server on port ${PORT}`)
  logger.info(`Health check: http://localhost:${PORT}/health`)
})

// ============================================
// REDIS SUBSCRIPTIONS
// ============================================

// Store message handler reference for cleanup
let messageHandler: ((channel: string, message: string) => Promise<void>) | null = null

if (subscriber) {
  subscriber.subscribe(
    'telegram:send',
    'telegram:auth',
    'telegram:sync-history',
    'telegram:get-me',
    'telegram:disconnect',
    'telegram:download-media',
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
        case 'telegram:send':
          await handleSendMessage(data)
          break
        case 'telegram:auth':
          await handleAuthRequest(data)
          break
        case 'telegram:sync-history':
          await handleSyncHistory(data)
          break
        case 'telegram:get-me':
          await handleGetMe(data)
          break
        case 'telegram:disconnect':
          await handleDisconnect(data)
          break
        case 'telegram:download-media':
          await handleDownloadMedia(data)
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

// ============================================
// INITIALIZATION
// ============================================

if (subscriber && publisher) {
  initializeTelegramClients()
    .then(() => logger.info('All clients initialized'))
    .catch((err) => logger.error('Initialization failed:', err))
} else {
  logger.warn('Skipping Telegram client initialization (no Redis)')
}

// ============================================
// GRACEFUL SHUTDOWN
// ============================================

process.on('SIGTERM', async () => {
  logger.info('Shutting down...')
  
  // Clear all health check intervals
  for (const [id, interval] of healthCheckIntervals.entries()) {
    clearInterval(interval)
  }
  healthCheckIntervals.clear()
  
  // Remove Redis message handler
  if (subscriber && messageHandler) {
    try {
      subscriber.removeListener('message', messageHandler)
    } catch (error) {
      logger.warn('Failed to remove message handler:', error)
    }
  }
  
  // Disconnect all active clients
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
  process.exit(0)
})

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason)
})

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error)
  process.exit(1)
})
