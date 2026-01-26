import { Redis } from "ioredis"
import { logger } from "./logger"
import { prisma } from "./db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@prisma/client"
import { ensureLeadSource } from "./lead-sources"
import { emitEvent, recordTimelineEvent } from "./events"
import { broadcastRealtime, broadcastNotification } from "./realtime"
import { publishWithRetry } from "./telegram-retry"
import { 
  trackMessageSent, 
  trackMessageReceived, 
  trackAuthAttempt,
  withMetrics,
  setActiveConnections 
} from "./telegram-metrics"
import { userInfoCache, chatCache } from "./multi-level-cache"
import { sessionManager } from "./telegram-session-manager"
import { chatValidator } from "./telegram-chat-validator"
import { cacheWarmer } from "./telegram-cache-warmer"

let publisher: Redis | null = null
let subscriber: Redis | null = null
let messageSubscriber: Redis | null = null
let subscriberInitializing: Promise<Redis | null> | null = null

const REDIS_URL = process.env.REDIS_URL
const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  send: withTelegramPrefix("telegram:send"),
  auth: withTelegramPrefix("telegram:auth"),
  syncHistory: withTelegramPrefix("telegram:sync-history"),
  getMe: withTelegramPrefix("telegram:get-me"),
  activateClient: withTelegramPrefix("telegram:activate-client"),
  authResponse: withTelegramPrefix("telegram:auth-response"),
  sent: withTelegramPrefix("telegram:sent"),
  userInfo: withTelegramPrefix("telegram:user-info"),
  message: withTelegramPrefix("telegram:message"),
  activateResponse: withTelegramPrefix("telegram:activate-response"),
  sessionTerminated: withTelegramPrefix("telegram:session-terminated"),
}
const USER_INFO_CACHE_TTL = 300
const DEFAULT_TIMEOUT_MS = 30000
const AUTH_TIMEOUT_MS = 60000

function getPublisher() {
  if (!publisher && REDIS_URL) {
    publisher = new Redis(REDIS_URL, {
      tls: REDIS_URL.includes('upstash.io') ? { rejectUnauthorized: false } : 
           REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      maxRetriesPerRequest: 3,
    })
  }
  return publisher
}

async function ensureSubscriber() {
  // ✅ Prevent duplicate subscriber creation with promise caching
  if (subscriberInitializing) {
    return subscriberInitializing
  }
  
  if (subscriber) {
    return subscriber
  }
  
  if (!REDIS_URL) {
    return null
  }

  subscriberInitializing = (async () => {
    try {
      const newSubscriber = new Redis(REDIS_URL, {
        tls: REDIS_URL.includes('upstash.io') ? { rejectUnauthorized: false } : 
             REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
        maxRetriesPerRequest: 3,
        retryStrategy: (times) => {
          if (times > 3) return null
          return Math.min(times * 100, 3000)
        },
        lazyConnect: true,
      })

      // ✅ Reconnection handling
      newSubscriber.on('error', (err) => {
        logger.error({ err }, 'Telegram subscriber error')
      })
      
      newSubscriber.on('close', () => {
        logger.warn('Telegram subscriber connection closed')
      })
      
      newSubscriber.on('reconnecting', () => {
        logger.info('Telegram subscriber reconnecting...')
      })
      
      newSubscriber.on('connect', () => {
        logger.info('Telegram subscriber connected')
      })

      await newSubscriber.connect()
      await newSubscriber.subscribe(
        telegramChannels.authResponse,
        telegramChannels.sent,
        telegramChannels.userInfo,
        telegramChannels.activateResponse
      )
      
      subscriber = newSubscriber
      return subscriber
    } catch (error) {
      logger.warn({ err: error }, "Failed to connect Redis subscriber for Telegram")
      subscriber = null
      return null
    } finally {
      subscriberInitializing = null
    }
  })()
  
  return subscriberInitializing
}

interface TelegramResponseFilter {
  (data: TelegramResponse): boolean
}

interface TelegramResponse {
  sessionId?: string
  action?: string
  success?: boolean
  error?: string
  sessionString?: string
  phoneCodeHash?: string
  requestId?: string
  messageId?: string
  externalMessageId?: number | string
  user?: TelegramUserInfo
}

export interface TelegramUserInfo {
  id: string
  username: string
  firstName: string
  lastName: string
  phone?: string
}

class TelegramTimeoutError extends Error {
  constructor(operation: string, timeoutMs: number) {
    super(`Telegram ${operation} timed out after ${timeoutMs}ms`)
    this.name = "TelegramTimeoutError"
  }
}

async function waitForResponse(
  channel: string,
  filter: TelegramResponseFilter,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<TelegramResponse> {
  const sub = await ensureSubscriber()
  if (!sub) {
    throw new Error("Redis not configured")
  }

  return new Promise((resolve, reject) => {
    let isResolved = false
    let handler: ((ch: string, message: string) => void) | null = null
    let timeoutId: NodeJS.Timeout | null = null
    
    const cleanup = () => {
      if (timeoutId) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      if (handler) {
        try {
          sub.removeListener("message", handler)
          handler = null
        } catch (error) {
          logger.warn({ err: error }, "Failed to remove listener")
        }
      }
    }
    
    timeoutId = setTimeout(() => {
      if (!isResolved) {
        isResolved = true
        cleanup()
        reject(new TelegramTimeoutError(channel, timeoutMs))
      }
    }, timeoutMs)

    handler = (ch: string, message: string) => {
      if (isResolved) return
      
      if (ch === channel) {
        try {
          const data = JSON.parse(message) as TelegramResponse
          logger.debug({ channel, data, expectedSessionId: "waiting" }, "Received Telegram response")
          if (filter(data)) {
            logger.info({ channel, action: data.action, sessionId: data.sessionId }, "Filter matched, resolving")
            isResolved = true
            cleanup()
            resolve(data)
          }
        } catch (error) {
          logger.warn({ err: error, channel }, "Failed to parse Telegram response")
        }
      }
    }

    try {
      sub.on("message", handler)
    } catch (error) {
      cleanup()
      reject(new Error(`Failed to set up message listener: ${error instanceof Error ? error.message : 'Unknown error'}`))
    }
  })
}

// Dummy interface for compatibility
export interface TelegramClientStub {
  sessionId: string;
  phone?: string;
  sessionString?: string;
}

// ==========================================
// Auth Functions (Bridge)
// ==========================================

export async function createTelegramClient(credentials: { apiId: number; apiHash: string; phone: string }): Promise<TelegramClientStub> {
  const sessionId = `auth-${credentials.phone}-${Date.now()}`

  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  // Ensure subscriber is ready BEFORE publishing
  await ensureSubscriber()

  logger.info({ sessionId, phone: credentials.phone }, "Creating Telegram client")

  // Set up response listener BEFORE publishing
  const responsePromise = waitForResponse(
    telegramChannels.authResponse, 
    (data) => data.sessionId === sessionId && data.action === 'client-created',
    AUTH_TIMEOUT_MS
  )

  // Small delay to ensure listener is attached
  await new Promise(resolve => setTimeout(resolve, 50))

  await publishWithRetry(pub, telegramChannels.auth, JSON.stringify({
    action: "create-client",
    sessionId,
    phone: credentials.phone
  }))

  const response = await responsePromise

  if (!response.success) {
    throw new Error(response.error || "Failed to create client")
  }

  logger.info({ sessionId }, "Telegram client created successfully")

  return { sessionId, phone: credentials.phone }
}

export async function sendPhoneCode(client: TelegramClientStub, phone: string) {
  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  // Ensure subscriber is ready
  await ensureSubscriber()

  logger.info({ sessionId: client.sessionId, phone }, "Sending phone code")

  // Set up response listener BEFORE publishing
  const sub = await ensureSubscriber()
  if (!sub) throw new Error("Redis not configured")

  const responsePromise = new Promise<TelegramResponse>((resolve, reject) => {
    let isResolved = false
    let lastError: TelegramResponse | null = null

    const timeout = setTimeout(() => {
      if (!isResolved) {
        isResolved = true
        cleanup()
        if (lastError?.error) {
          reject(new Error(lastError.error))
        } else {
          reject(new TelegramTimeoutError("send-code", AUTH_TIMEOUT_MS))
        }
      }
    }, AUTH_TIMEOUT_MS)

    const handler = (ch: string, message: string) => {
      if (isResolved || ch !== telegramChannels.authResponse) return

      try {
        const data = JSON.parse(message) as TelegramResponse
        if (data.sessionId !== client.sessionId) return

        if (data.action === "code-sent" && data.success !== false) {
          isResolved = true
          cleanup()
          resolve(data)
          return
        }

        if (data.action === "send-code" && data.success === false) {
          lastError = data
        }
      } catch (error) {
        logger.warn({ err: error }, "Failed to parse Telegram response")
      }
    }

    const cleanup = () => {
      clearTimeout(timeout)
      try {
        sub.off("message", handler)
      } catch (error) {
        logger.warn({ err: error }, "Failed to remove listener")
      }
    }

    sub.on("message", handler)
  })

  // Small delay to ensure listener is attached
  await new Promise(resolve => setTimeout(resolve, 50))

  await publishWithRetry(pub, telegramChannels.auth, JSON.stringify({
    action: "send-code",
    sessionId: client.sessionId,
    phone
  }))

  const response = await responsePromise

  if (!response.phoneCodeHash) {
    throw new Error("phoneCodeHash not received from service")
  }

  logger.info({ sessionId: client.sessionId }, "Phone code sent successfully")

  return { phoneCodeHash: response.phoneCodeHash }
}

export async function signInWithCode(
  client: TelegramClientStub,
  phone: string,
  phoneCodeHash: string,
  code: string
) {
  return withMetrics('sign_in_code', async () => {
    const pub = getPublisher()
    if (!pub) throw new Error("Redis not configured")

    // Ensure subscriber is ready
    await ensureSubscriber()

    // Set up response listener BEFORE publishing
    const responsePromise = waitForResponse(
      telegramChannels.authResponse, 
      (data) => data.sessionId === client.sessionId && (data.action === 'signed-in' || !!data.error),
      AUTH_TIMEOUT_MS
    )

    // Small delay to ensure listener is attached
    await new Promise(resolve => setTimeout(resolve, 50))

    await publishWithRetry(pub, telegramChannels.auth, JSON.stringify({
      action: "sign-in",
      sessionId: client.sessionId,
      phone,
      phoneCodeHash,
      code
    }))

    const response = await responsePromise

    if (!response.success) {
      trackAuthAttempt(false, 'code')
      if (response.sessionString) {
        client.sessionString = response.sessionString
      }
      if (response.error?.includes("SESSION_PASSWORD_NEEDED")) {
        const err = new Error("SESSION_PASSWORD_NEEDED") as Error & { errorMessage: string }
        err.errorMessage = "SESSION_PASSWORD_NEEDED"
        throw err
      }
      throw new Error(response.error || "Failed to sign in")
    }

    trackAuthAttempt(true, 'code')

    if (response.sessionString) {
      client.sessionString = response.sessionString
    }

    return {
      id: "unknown",
      username: "",
      firstName: "Telegram User",
      lastName: ""
    }
  })
}

export async function signInWith2FA(
  client: TelegramClientStub,
  password: string
) {
  return withMetrics('sign_in_2fa', async () => {
    const pub = getPublisher()
    if (!pub) throw new Error("Redis not configured")

    // Ensure subscriber is ready
    await ensureSubscriber()

    // Set up response listener BEFORE publishing
    const responsePromise = waitForResponse(
      telegramChannels.authResponse, 
      (data) => data.sessionId === client.sessionId && (data.action === 'signed-in' || !!data.error),
      AUTH_TIMEOUT_MS
    )

    // Small delay to ensure listener is attached
    await new Promise(resolve => setTimeout(resolve, 50))

    await pub.publish(telegramChannels.auth, JSON.stringify({
      action: "sign-in-2fa",
      sessionId: client.sessionId,
      password,
      sessionString: client.sessionString
    }))

    const response = await responsePromise

    if (!response.success) {
      trackAuthAttempt(false, '2fa')
      throw new Error(response.error || "Failed to sign in with 2FA")
    }

    trackAuthAttempt(true, '2fa')

    if (response.sessionString) {
      client.sessionString = response.sessionString
    }

    return {
      id: "unknown",
      username: "",
      firstName: "Telegram User",
      lastName: ""
    }
  })
}

export function getSessionString(client: TelegramClientStub): string {
  return client.sessionString || ""
}

// ==========================================
// Activate Client Function
// ==========================================

export async function activateTelegramClient(
  channelAccountId: string
): Promise<TelegramUserInfo | null> {
  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  await ensureSubscriber()

  const requestId = `activate-${Date.now()}`

  logger.info({ channelAccountId, requestId }, "Activating telegram client")

  const responsePromise = waitForResponse(
    telegramChannels.activateResponse,
    (data) => data.requestId === requestId,
    AUTH_TIMEOUT_MS
  )

  await new Promise(resolve => setTimeout(resolve, 50))

  await pub.publish(telegramChannels.activateClient, JSON.stringify({
    channelAccountId,
    requestId
  }))

  const response = await responsePromise

  if (!response.success) {
    throw new Error(response.error || "Failed to activate client")
  }

  logger.info({ channelAccountId }, "Telegram client activated successfully")

  return response.user ?? null
}

// ==========================================
// Message Functions
// ==========================================

export async function sendTelegramMessage(
  channelAccountId: string,
  chatId: string,
  text: string
): Promise<{ id: string; externalMessageId?: string }> {
  return withMetrics('send_message', async () => {
    // Validate inputs
    if (!channelAccountId || typeof channelAccountId !== 'string') {
      throw new Error('Invalid channelAccountId')
    }
    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error('Invalid chatId')
    }
    if (!text || typeof text !== 'string') {
      throw new Error('Invalid text')
    }
    
    // ✅ Validate chat ID before sending
    const validation = await chatValidator.validateChatId(channelAccountId, chatId)
    if (!validation.valid) {
      throw new Error(`Invalid chat ID: ${chatId}. ${validation.error || 'Chat not found'}`)
    }
    
    const pub = getPublisher()
    if (!pub) throw new Error("Redis not configured")

    const messageId = `msg-${Date.now()}-${Math.random()}`

    // Get workspaceId for metrics
    const account = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      select: { workspaceId: true }
    })

    await pub.publish(telegramChannels.send, JSON.stringify({
      channelAccountId,
      chatId: String(chatId), // Normalize to string
      text,
      messageId
    }))

    // Wait for response from telegram-service
    try {
      const response = await waitForResponse(
        telegramChannels.sent,
        (data) => data.messageId === messageId,
        DEFAULT_TIMEOUT_MS
      )

      if (!response.success) {
        if (account) trackMessageSent(account.workspaceId, false)
        throw new Error(response.error || "Failed to send message")
      }

      if (account) trackMessageSent(account.workspaceId, true)

      return {
        id: messageId,
        externalMessageId: response.externalMessageId?.toString(),
      }
    } catch (error) {
      if (account) trackMessageSent(account.workspaceId, false)
      // If timeout or error, still return the messageId for tracking
      logger.warn({ err: error, messageId }, "Failed to get send confirmation, but message may have been sent")
      return { id: messageId }
    }
  })
}

// ==========================================
// Info Functions
// ==========================================

export async function getConnectedClient(_channelAccountId: string) {
  return null
}

// ✅ Revalidation lock to prevent duplicate requests with TTL cleanup
const revalidationLocks = new Map<string, { promise: Promise<void>, timestamp: number }>()
const REVALIDATION_LOCK_TTL = 60000 // 1 minute

// ✅ Cleanup old locks periodically
setInterval(() => {
  const now = Date.now()
  for (const [key, value] of revalidationLocks.entries()) {
    if (now - value.timestamp > REVALIDATION_LOCK_TTL) {
      revalidationLocks.delete(key)
    }
  }
}, 30000) // Cleanup every 30 seconds

// This now fetches from service via Redis, expects channelAccountId as arg
// Overloaded to support old usage (client object) but will fail or return dummy
export async function getMe(arg: string | TelegramClientStub): Promise<TelegramUserInfo | null> {
  if (typeof arg === 'string') {
    const channelAccountId = arg
    
    // ✅ Multi-level cache: L1 (Memory) → L2 (Redis)
    const cached = await userInfoCache.get(channelAccountId)
    if (cached) {
      return cached
    }

    // ✅ No cache - fetch fresh
    const pub = getPublisher()
    if (!pub) throw new Error("Redis not configured")
    
    const requestId = `req-${Date.now()}`
    await pub.publish(telegramChannels.getMe, JSON.stringify({
      channelAccountId,
      requestId
    }))

    const response = await waitForResponse(telegramChannels.userInfo, (data) => data.requestId === requestId)
    if (!response.success) throw new Error(response.error)
    
    if (response.user) {
      // Store in multi-level cache
      await userInfoCache.set(channelAccountId, response.user)
    }
    
    return response.user ?? null
  } else {
    return {
      id: "unknown",
      username: "",
      firstName: "Telegram User",
      lastName: "",
      phone: arg.phone || ""
    }
  }
}



export async function startTelegramBridge() {
  try {
    await ensureSubscriber()
    await startMessageSubscriber()
    
    // ✅ Start session manager
    sessionManager.start()
    
    // ✅ Start cache warmer
    await cacheWarmer.start()
    
    if (subscriber) {
      logger.info("Telegram bridge initialized with session manager and cache warmer")
    } else {
      logger.warn("Telegram bridge not initialized: Redis not configured")
    }
  } catch (error) {
    logger.warn({ err: error }, "Telegram bridge initialization failed (Redis unavailable)")
  }
}

async function startMessageSubscriber() {
  if (messageSubscriber || !REDIS_URL) return

  try {
    messageSubscriber = new Redis(REDIS_URL, {
      tls: REDIS_URL.includes('upstash.io') ? { rejectUnauthorized: false } : 
           REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    })

    await messageSubscriber.connect()
    await messageSubscriber.subscribe(
      telegramChannels.message,
      telegramChannels.sessionTerminated
    )

    // ✅ Store handler reference to prevent duplicate handlers
    const messageHandler = async (channel: string, message: string) => {
      try {
        if (channel === telegramChannels.sessionTerminated) {
          const data = JSON.parse(message) as {
            channelAccountId: string
            workspaceId: string
            reason: string
          }
          await handleSessionTerminated(data)
          return
        }

        const data = JSON.parse(message) as {
          channelAccountId: string
          workspaceId: string
          chatId: string
          messageId: number
          text: string
          fromId?: string
          media?: boolean
          mediaInfo?: { fileId: string; mimeType?: string; fileName?: string }
          timestamp: number
          isHistory?: boolean
        }

        await handleIncomingTelegramMessage(data)
      } catch (error) {
        logger.error({ err: error }, "Failed to process telegram message")
      }
    }

    // ✅ Remove any existing handlers before adding new one
    messageSubscriber.removeAllListeners('message')
    messageSubscriber.on("message", messageHandler)

    logger.info("Telegram message subscriber started")
  } catch (error) {
    logger.warn({ err: error }, "Failed to start telegram message subscriber")
    messageSubscriber = null
  }
}

async function handleSessionTerminated(data: {
  channelAccountId: string
  workspaceId: string
  reason: string
}) {
  const { channelAccountId, workspaceId, reason } = data
  
  logger.info({ channelAccountId, workspaceId, reason }, "Telegram session terminated from device")

  broadcastRealtime(workspaceId, {
    type: "telegram.session_terminated",
    payload: {
      channelAccountId,
      reason,
    },
  })

  await broadcastNotification(workspaceId, {
    title: "Telegram uzildi",
    message: "Telegram sessiyasi telefoningizdan o'chirildi. Qayta ulash uchun sozlamalarga o'ting.",
    type: "warning",
  })
}

interface IncomingTelegramMessage {
  channelAccountId: string
  workspaceId: string
  chatId: string
  messageId: number
  text: string
  fromId?: string
  media?: boolean
  mediaInfo?: { fileId: string; mimeType?: string; fileName?: string }
  timestamp: number
  isHistory?: boolean
}

async function handleIncomingTelegramMessage(data: IncomingTelegramMessage) {
  const { channelAccountId, workspaceId, chatId, messageId, text, fromId, timestamp, isHistory, media, mediaInfo } = data

  const lockKey = withTelegramPrefix(`lock:telegram:message:${workspaceId}:${messageId}`)
  const pub = getPublisher()
  let lockAcquired = false
  
  if (pub) {
    const result = await pub.set(lockKey, "processing", "EX", 10, "NX")
    lockAcquired = !!result
    if (!lockAcquired) {
      logger.debug({ messageId }, "Message already being processed, skipping")
      return
    }
  }

  try {
    // ✅ Database-level duplicate check
    const existingMessage = await prisma.message.findFirst({
      where: {
        workspaceId,
        externalMessageId: String(messageId),
      },
      select: { id: true }
    })

    if (existingMessage) {
      logger.debug({ messageId }, "Message already exists in database, skipping")
      return
    }
    const account = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      select: { id: true, workspaceId: true, credentials: true }
    })

    if (!account) {
      logger.warn({ channelAccountId }, "Channel account not found for telegram message")
      return
    }

    interface TelegramCredentials {
      id?: string
      phone?: string
      username?: string
      firstName?: string
      lastName?: string
    }
    
    const credentials = account.credentials as TelegramCredentials | null
    const myUserId = credentials?.id

    if (fromId && myUserId && fromId === myUserId) {
      logger.debug({ messageId }, "Ignoring outgoing message from self")
      return
    }

    // Remove duplicate check here since we already checked above

    let contactId: string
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
      contactId = existingIdentity.contactId
    } else {
      const leadSource = await ensureLeadSource(workspaceId, "telegram", "Telegram")
      const contact = await prisma.contact.create({
        data: {
          workspaceId,
          name: `Telegram ${chatId}`,
          leadSourceId: leadSource.id,
          utmSource: "telegram",
        },
      })

      await prisma.contactIdentity.create({
        data: {
          workspaceId,
          contactId: contact.id,
          provider: Provider.telegram,
          externalId: chatId,
        },
      })

      contactId = contact.id

      if (!isHistory) {
        const lead = await prisma.lead.create({
          data: {
            workspaceId,
            contactId: contact.id,
            title: `Telegram so'rovi`,
            name: `Telegram ${chatId}`,
            leadSourceId: leadSource.id,
            utmSource: "telegram",
            status: "NEW",
          },
        })

        broadcastRealtime(workspaceId, {
          type: "lead.created",
          payload: { leadId: lead.id, source: "Telegram" },
        })
      }
    }

    const messageAt = new Date(timestamp)
    const slaBreachAt = new Date(Date.now() + 60 * 60 * 1000)

    const conversation = await prisma.conversation.upsert({
      where: {
        workspaceId_externalChatId: { workspaceId, externalChatId: chatId },
      },
      update: {
        lastMessageAt: messageAt,
        unreadCount: { increment: 1 },
        contactId,
        channelAccountId,
        archivedAt: null,
        deletedAt: null,
        slaBreachAt: isHistory ? undefined : slaBreachAt,
        slaStatus: isHistory ? undefined : "ok",
      },
      create: {
        workspaceId,
        channelAccountId,
        externalChatId: chatId,
        contactId,
        lastMessageAt: messageAt,
        unreadCount: 1,
        slaBreachAt,
        slaStatus: "ok",
      },
    })

    const savedMessage = await prisma.message.create({
      data: {
        workspaceId,
        conversationId: conversation.id,
        direction: Direction.in,
        externalMessageId: String(messageId),
        text: text || "",
        mediaUrl: media && mediaInfo ? `tg://${channelAccountId}/${mediaInfo.fileId}` : undefined,
        mediaType: mediaInfo?.mimeType,
        status: MessageStatus.sent,
        createdAt: messageAt,
      },
    }).catch((error) => {
      // ✅ Handle duplicate error gracefully
      if (error.code === 'P2002') {
        logger.debug({ messageId }, "Message already exists (caught by unique constraint)")
        return null
      }
      throw error
    })

    if (!savedMessage) {
      // Message was duplicate, skip further processing
      return
    }

    // ✅ Track metrics
    trackMessageReceived(workspaceId)

    if (!isHistory) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "message.received.telegram",
        payload: {
          messageId: savedMessage.id,
          externalMessageId: savedMessage.externalMessageId,
          text: savedMessage.text,
          chatId,
        },
      })

      await emitEvent({
        name: "message.received",
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          channel: Provider.telegram,
        },
      })

      broadcastRealtime(workspaceId, {
        type: "message.received",
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          message: savedMessage,
        },
      })
    }

    logger.info({ messageId: savedMessage.id, chatId, isHistory }, "Telegram message saved from service")
  } finally {
    if (pub && lockAcquired) {
      await pub.del(lockKey).catch(() => {})
    }
  }
}

export async function startMessageListener(channelAccountId: string) {
  // Service handles this
  return
}

export async function syncTelegramHistory(channelAccountId: string, workspaceId: string) {
  // Bridge implementation for history sync
  // For now, publishing a request to Redis
  const pub = getPublisher()
  if (!pub) {
    logger.warn("Redis not configured, skipping history sync")
    return
  }

  await pub.publish(telegramChannels.syncHistory, JSON.stringify({
    channelAccountId,
    workspaceId
  }))

  logger.info({ channelAccountId, workspaceId }, "[telegram] History sync requested")
}

export async function disconnectTelegramClient(channelAccountId: string, logOut = false) {
  const pub = getPublisher()
  if (!pub) {
    logger.warn("Redis not configured, skipping disconnect")
    return
  }

  const telegramDisconnectChannel = withTelegramPrefix("telegram:disconnect")
  await pub.publish(telegramDisconnectChannel, JSON.stringify({
    channelAccountId,
    logOut
  }))

  logger.info({ channelAccountId, logOut }, "[telegram] Disconnect requested")
}
