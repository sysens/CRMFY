import 'dotenv/config'
import { TelegramClient, Api } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { Redis } from 'ioredis'
import { PrismaClient } from '@prisma/client'
import * as http from 'http'
import * as crypto from 'crypto'
import bigInt from 'big-integer'

interface TelegramError extends Error {
  code?: number
}

interface AuthRequestData {
  action: string
  sessionId: string
  phone?: string
  code?: string
  password?: string
  phoneCodeHash?: string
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
      console.error('[telegram-service] Decryption failed:', err)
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
      console.error('[telegram-service] Decryption failed:', err)
      return payload
    }
  }
  
  return payload
}

let subscriber: Redis | null = null
let publisher: Redis | null = null

try {
  // Subscriber for receiving messages
  subscriber = new Redis(process.env.REDIS_URL!, {
    tls: {
      rejectUnauthorized: false
    },
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      const delay = Math.min(times * 50, 2000)
      return delay
    }
  })
  
  // Publisher for sending messages
  publisher = new Redis(process.env.REDIS_URL!, {
    tls: {
      rejectUnauthorized: false
    },
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      const delay = Math.min(times * 50, 2000)
      return delay
    }
  })
  
  subscriber.on('error', (err) => {
    console.error('[telegram-service] Subscriber error:', err.message)
  })
  
  subscriber.on('connect', () => {
    console.log('[telegram-service] Redis subscriber connected')
  })
  
  publisher.on('error', (err) => {
    console.error('[telegram-service] Publisher error:', err.message)
  })
  
  publisher.on('connect', () => {
    console.log('[telegram-service] Redis publisher connected')
  })
} catch (error) {
  console.error('[telegram-service] Failed to initialize Redis:', error)
  subscriber = null
  publisher = null
}

const API_ID = parseInt(process.env.TELEGRAM_API_ID!)
const API_HASH = process.env.TELEGRAM_API_HASH!

const activeClients = new Map<string, TelegramClient>()
const tempClients = new Map<string, TelegramClient>() // For auth flow

console.log('[telegram-service] Starting...')

// Helper function for safe Redis publish
async function safeRedisPublish(channel: string, message: string) {
  if (publisher) {
    try {
      await publisher.publish(channel, message)
    } catch (error) {
      console.error(`[telegram-service] Failed to publish to ${channel}:`, error)
    }
  } else {
    console.warn(`[telegram-service] Cannot publish to ${channel}: Publisher not connected`)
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

  console.log(`[telegram-service] Found ${channels.length} Telegram channels`)

  for (const channel of channels) {
    try {
      if (!channel.telegramSession) {
        console.log(`[telegram-service] No telegramSession for ${channel.id}, skipping`)
        continue
      }

        const encryptedSessionString = channel.telegramSession.sessionString
        const sessionString = decryptSecret(encryptedSessionString)
      
      if (!sessionString || sessionString.length === 0) {
        console.error(`[telegram-service] Empty session string after decryption for ${channel.id}`)
        continue
      }
      
      const session = new StringSession(sessionString)
      const client = new TelegramClient(session, API_ID, API_HASH, {
        connectionRetries: 5,
      })

      await client.connect()
      console.log(`[telegram-service] Connected: ${channel.id}`)
      
      // Check if session is still valid
      const isAuthorized = await client.isUserAuthorized()
      if (!isAuthorized) {
        console.log(`[telegram-service] Session invalid for ${channel.id}, marking as disconnected`)
        await prisma.channelAccount.update({
          where: { id: channel.id },
          data: { status: 'disconnected' }
        })
        await prisma.telegramSession.update({
          where: { channelAccountId: channel.id },
          data: { status: 'disconnected' }
        })
        continue
      }
      
      activeClients.set(channel.id, client)

      // Listen for new messages
      client.addEventHandler(async (event: NewMessageEvent) => {
        console.log(`[telegram-service] Event received for ${channel.id}`)
        const message = event.message
        
        // Get chat to check if it's a user chat
        const chat = await message.getChat().catch(() => null)
        if (!chat) {
          console.log(`[telegram-service] Could not get chat for message ${message.id}`)
          return
        }
        
        // Only process user chats (not groups or channels)
        if (chat.className !== 'User') {
          console.log(`[telegram-service] Ignoring non-user chat: ${chat.className}`)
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
          let mediaInfo: { fileId: string; mimeType?: string; fileName?: string } | undefined
          if (message.media) {
            const media = message.media as { document?: { id: bigInt.BigInteger; accessHash: bigInt.BigInteger; fileReference: Buffer; mimeType?: string }; photo?: { id: bigInt.BigInteger; accessHash: bigInt.BigInteger; fileReference: Buffer } }
            if (media.document) {
              const doc = media.document
              mediaInfo = {
                fileId: `${doc.id.toString()}_${doc.accessHash.toString()}_${doc.fileReference.toString('base64')}`,
                mimeType: doc.mimeType,
              }
            } else if (media.photo) {
              const photo = media.photo
              mediaInfo = {
                fileId: `photo_${photo.id.toString()}_${photo.accessHash.toString()}_${photo.fileReference.toString('base64')}`,
                mimeType: 'image/jpeg',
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
        
        console.log(`[telegram-service] Message published to Redis: ${channel.id}, chatId: ${message.chatId}, text: ${message.text?.substring(0, 50)}`)
      }, new NewMessage({}))

    } catch (error) {
      const telegramError = error as TelegramError
      console.error(`[telegram-service] Failed to connect ${channel.id}:`, error)
      
      // Check if it's an auth error
      if (telegramError?.message?.includes('AUTH_KEY') || 
          telegramError?.message?.includes('SESSION_') || 
          telegramError?.code === 401) {
        console.log(`[telegram-service] Auth error for ${channel.id}, marking as disconnected`)
        await prisma.channelAccount.update({
          where: { id: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => console.error('Failed to update account status:', err))
        
        await prisma.telegramSession.update({
          where: { channelAccountId: channel.id },
          data: { status: 'disconnected' }
        }).catch(err => console.error('Failed to update session status:', err))
      }
    }
  }
}

// ============================================
// AUTHENTICATION FUNCTIONS
// ============================================

async function handleAuthRequest(data: AuthRequestData) {
  const { action, sessionId, phone, code, password } = data

  try {
    if (action === 'create-client') {
      // Create new client for auth
      const session = new StringSession('')
      const client = new TelegramClient(session, API_ID, API_HASH, {
        connectionRetries: 5,
      })
      
      await client.connect()
      tempClients.set(sessionId, client)
      
      await safeRedisPublish('telegram:auth-response', JSON.stringify({
        sessionId,
        success: true,
        action: 'client-created',
      }))
      
      } else if (action === 'send-code') {
        const client = tempClients.get(sessionId)
        if (!client) throw new Error('Client not found')
        if (!phone) throw new Error('Phone number is required')
        
        await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone)
      
      await safeRedisPublish('telegram:auth-response', JSON.stringify({
        sessionId,
        success: true,
        action: 'code-sent',
      }))
      
    } else if (action === 'sign-in') {
      const client = tempClients.get(sessionId)
      if (!client) throw new Error('Client not found')
      
      await client.invoke(
        new Api.auth.SignIn({
          phoneNumber: phone,
          phoneCodeHash: data.phoneCodeHash,
          phoneCode: code,
        })
      )
      
      const sessionString = (client.session as StringSession).save()
      
      await safeRedisPublish('telegram:auth-response', JSON.stringify({
        sessionId,
        success: true,
        action: 'signed-in',
        sessionString,
      }))
      
      tempClients.delete(sessionId)
      
    } else if (action === 'sign-in-2fa') {
      const client = tempClients.get(sessionId)
      if (!client) throw new Error('Client not found')
      
        // Sign in with 2FA password
        try {
          if (!password) throw new Error('Password is required')
          await client.signInWithPassword(
            { apiId: API_ID, apiHash: API_HASH },
            {
              password: async () => password,
              onError: (err: Error) => {
                throw err
              },
            }
          )
        
        const sessionString = (client.session as StringSession).save()
        
        await safeRedisPublish('telegram:auth-response', JSON.stringify({
          sessionId,
          success: true,
          action: 'signed-in',
          sessionString,
        }))
        
        tempClients.delete(sessionId)
      } catch (error) {
        throw new Error('Invalid 2FA password')
      }
    }
    
  } catch (error) {
    await safeRedisPublish('telegram:auth-response', JSON.stringify({
      sessionId,
      success: false,
      action,
      error: error instanceof Error ? error.message : 'Unknown error',
    }))
  }
}

// ============================================
// MESSAGE SENDING
// ============================================

async function handleSendMessage(data: SendMessageData) {
  const { channelAccountId, chatId, text, messageId, media } = data
  
  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    let result
    if (media) {
      // Send media message
      result = await client.sendFile(chatId, {
        file: media.url,
        caption: text,
      })
    } else {
      // Send text message
      result = await client.sendMessage(chatId, { message: text })
    }
    
    await safeRedisPublish('telegram:sent', JSON.stringify({
      messageId,
      success: true,
      externalMessageId: result.id,
      timestamp: Date.now(),
    }))
    
    console.log(`[telegram-service] Message sent: ${channelAccountId} -> ${chatId}`)
  } catch (error) {
    const telegramError = error as TelegramError
    console.error('[telegram-service] Failed to send message:', error)
    
    // Check if it's an auth error
    if (telegramError?.message?.includes('AUTH_KEY') || 
        telegramError?.message?.includes('SESSION_') || 
        telegramError?.code === 401) {
      console.log(`[telegram-service] Auth error for ${channelAccountId}, marking as disconnected`)
      
      await prisma.channelAccount.update({
        where: { id: channelAccountId },
        data: { status: 'disconnected' }
      }).catch(err => console.error('Failed to update account status:', err))
      
      await prisma.telegramSession.update({
        where: { channelAccountId },
        data: { status: 'disconnected' }
      }).catch(err => console.error('Failed to update session status:', err))
      
      // Remove from active clients
      activeClients.delete(channelAccountId)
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
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    const messages = await client.getMessages(chatId, { limit })
    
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
          
          await safeRedisPublish('telegram:message', JSON.stringify({
            channelAccountId,
            workspaceId,
            chatId: message.chatId?.toString(),
            messageId: message.id,
            text: message.message || '',
            fromId: senderId,
            media: message.media ? true : false,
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
    
    console.log(`[telegram-service] History synced: ${messages.length} messages`)
  } catch (error) {
    console.error('[telegram-service] Failed to sync history:', error)
    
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
      await client.disconnect()
      activeClients.delete(channelAccountId)
      console.log(`[telegram-service] Disconnected: ${channelAccountId}`)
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
  
  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    let buffer: Buffer
    const isPhoto = fileId.startsWith('photo_')
    const cleanFileId = isPhoto ? fileId.replace('photo_', '') : fileId
    const parts = cleanFileId.split('_')
    
    if (parts.length < 3) {
      throw new Error(`Invalid fileId format: ${fileId}`)
    }

    const [idStr, accessHashStr, fileRefBase64] = parts

    if (isPhoto) {
      buffer = await client.downloadFile(
        new Api.InputPhotoFileLocation({
          id: bigInt(idStr),
          accessHash: bigInt(accessHashStr),
          fileReference: Buffer.from(fileRefBase64, 'base64'),
          thumbSize: 'y',
        }),
        { dcId: undefined }
      ) as Buffer
    } else {
      buffer = await client.downloadFile(
        new Api.InputDocumentFileLocation({
          id: bigInt(idStr),
          accessHash: bigInt(accessHashStr),
          fileReference: Buffer.from(fileRefBase64, 'base64'),
          thumbSize: '',
        }),
        { dcId: undefined }
      ) as Buffer
    }

    if (publisher) {
      await publisher.setex(
        `telegram:media-response:${requestId}`,
        120,
        JSON.stringify({
          success: true,
          buffer: Buffer.from(buffer).toString('base64'),
        })
      )
    }
    
    console.log(`[telegram-service] Media downloaded: ${fileId}`)
  } catch (error) {
    console.error('[telegram-service] Failed to download media:', error)
    
    if (publisher) {
      await publisher.setex(
        `telegram:media-response:${requestId}`,
        120,
        JSON.stringify({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        })
      )
    }
  }
}

// ============================================
// REDIS SUBSCRIPTIONS
// ============================================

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
  console.log(`[telegram-service] HTTP server on port ${PORT}`)
  console.log(`[telegram-service] Health check: http://localhost:${PORT}/health`)
})

// ============================================
// REDIS SUBSCRIPTIONS
// ============================================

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
        console.error('[telegram-service] Failed to subscribe:', err)
      } else {
        console.log('[telegram-service] Subscribed to all channels')
      }
    }
  )

  subscriber.on('message', async (channel, message) => {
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
      console.error(`[telegram-service] Error handling ${channel}:`, error)
    }
  })
} else {
  console.warn('[telegram-service] Subscriber not available, running in health-check-only mode')
}

// ============================================
// INITIALIZATION
// ============================================

if (subscriber && publisher) {
  initializeTelegramClients()
    .then(() => console.log('[telegram-service] All clients initialized'))
    .catch((err) => console.error('[telegram-service] Initialization failed:', err))
} else {
  console.warn('[telegram-service] Skipping Telegram client initialization (no Redis)')
}

// ============================================
// GRACEFUL SHUTDOWN
// ============================================

process.on('SIGTERM', async () => {
  console.log('[telegram-service] Shutting down...')
  
  for (const [id, client] of activeClients.entries()) {
    try {
      await client.disconnect()
      console.log(`[telegram-service] Disconnected: ${id}`)
    } catch (error) {
      console.error(`[telegram-service] Failed to disconnect ${id}:`, error)
    }
  }
  
  for (const [id, client] of tempClients.entries()) {
    try {
      await client.disconnect()
    } catch (error) {
      console.error(`[telegram-service] Failed to disconnect temp ${id}:`, error)
    }
  }
  
  await prisma.$disconnect()
  if (subscriber) {
    await subscriber.quit()
  }
  if (publisher) {
    await publisher.quit()
  }
  process.exit(0)
})
