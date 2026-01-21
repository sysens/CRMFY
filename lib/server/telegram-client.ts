import { TelegramClient, Api } from "telegram"
import { StringSession } from "telegram/sessions"
import { NewMessage, NewMessageEvent } from "telegram/events"
import { prisma } from "./db"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@prisma/client"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastRealtime } from "./realtime"
import { decryptSecret } from "./crypto"
import { enqueueInboundMessage } from "./inbound"
import { uploadFile } from "./storage"
import { redis } from "./redis"
import { logger } from "./logger"
import { withCircuitBreaker } from "./circuit-breaker"

const TELEGRAM_CLIENT_PREFIX = "tg:client:"
const TELEGRAM_LOCK_PREFIX = "tg:lock:"
const HEARTBEAT_TTL = 120
const LOCK_TTL = 30000

const globalForTelegram = global as unknown as {
  activeClients: Map<string, TelegramClient>
  activeListeners: Set<string>
  workerId: string
  heartbeatIntervals: Map<string, NodeJS.Timeout>
}

const activeClients = globalForTelegram.activeClients ?? new Map<string, TelegramClient>()
const activeListeners = globalForTelegram.activeListeners ?? new Set<string>()
const heartbeatIntervals = globalForTelegram.heartbeatIntervals ?? new Map<string, NodeJS.Timeout>()
const workerId = globalForTelegram.workerId ?? `worker-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`

if (process.env.NODE_ENV !== "production") {
  globalForTelegram.activeClients = activeClients
  globalForTelegram.activeListeners = activeListeners
  globalForTelegram.heartbeatIntervals = heartbeatIntervals
  globalForTelegram.workerId = workerId
}

export { activeClients, activeListeners }
export function getWorkerId(): string {
  return workerId
}

export interface TelegramCredentials {
  apiId: number
  apiHash: string
  phone: string
  sessionString?: string
}

interface TelegramSessionState {
  workerId: string
  connectedAt: number
  lastHeartbeat: number
  status: "connected" | "disconnected" | "connecting"
}

async function acquireSessionLock(channelAccountId: string): Promise<boolean> {
  const lockKey = `${TELEGRAM_LOCK_PREFIX}${channelAccountId}`
  const result = await redis.set(lockKey, workerId, { nx: true, px: LOCK_TTL })
  return result === "OK"
}

async function releaseSessionLock(channelAccountId: string): Promise<void> {
  const lockKey = `${TELEGRAM_LOCK_PREFIX}${channelAccountId}`
  const currentOwner = await redis.get(lockKey)
  if (currentOwner === workerId) {
    await redis.del(lockKey)
  }
}

async function registerSession(channelAccountId: string): Promise<boolean> {
  const key = `${TELEGRAM_CLIENT_PREFIX}${channelAccountId}`
  const existing = await redis.get<TelegramSessionState>(key)

  if (existing && existing.workerId !== workerId) {
    const heartbeatAge = Date.now() - existing.lastHeartbeat
    if (heartbeatAge < HEARTBEAT_TTL * 1000) {
      logger.warn({
        channelAccountId,
        existingWorker: existing.workerId,
        currentWorker: workerId,
        heartbeatAge,
      }, "Session owned by another active worker")
      return false
    }
    logger.info({ channelAccountId, staleWorker: existing.workerId }, "Taking over stale session")
  }

  const state: TelegramSessionState = {
    workerId,
    connectedAt: existing?.connectedAt || Date.now(),
    lastHeartbeat: Date.now(),
    status: "connected",
  }

  await redis.set(key, JSON.stringify(state), { ex: HEARTBEAT_TTL })
  return true
}

async function updateHeartbeat(channelAccountId: string): Promise<void> {
  const key = `${TELEGRAM_CLIENT_PREFIX}${channelAccountId}`
  const existing = await redis.get<TelegramSessionState>(key)

  if (existing && existing.workerId === workerId) {
    existing.lastHeartbeat = Date.now()
    await redis.set(key, JSON.stringify(existing), { ex: HEARTBEAT_TTL })
  }
}

async function releaseSession(channelAccountId: string): Promise<void> {
  const key = `${TELEGRAM_CLIENT_PREFIX}${channelAccountId}`
  const existing = await redis.get<TelegramSessionState>(key)

  if (existing && existing.workerId === workerId) {
    await redis.del(key)
  }
  await releaseSessionLock(channelAccountId)
}

async function getSessionOwner(channelAccountId: string): Promise<string | null> {
  const key = `${TELEGRAM_CLIENT_PREFIX}${channelAccountId}`
  const state = await redis.get<TelegramSessionState>(key)
  
  if (!state) return null
  
  const heartbeatAge = Date.now() - state.lastHeartbeat
  if (heartbeatAge > HEARTBEAT_TTL * 1000) {
    await redis.del(key)
    return null
  }
  
  return state.workerId
}

function startHeartbeat(channelAccountId: string): void {
  if (heartbeatIntervals.has(channelAccountId)) return

  const interval = setInterval(async () => {
    try {
      const client = activeClients.get(channelAccountId)
      if (!client || !client.connected) {
        stopHeartbeat(channelAccountId)
        return
      }
      await updateHeartbeat(channelAccountId)
    } catch (err) {
      logger.error({ err, channelAccountId }, "Heartbeat update failed")
    }
  }, (HEARTBEAT_TTL / 2) * 1000)

  heartbeatIntervals.set(channelAccountId, interval)
}

function stopHeartbeat(channelAccountId: string): void {
  const interval = heartbeatIntervals.get(channelAccountId)
  if (interval) {
    clearInterval(interval)
    heartbeatIntervals.delete(channelAccountId)
  }
}

export async function createTelegramClient(credentials: TelegramCredentials): Promise<TelegramClient> {
  const session = new StringSession(credentials.sessionString || "")
  const client = new TelegramClient(session, credentials.apiId, credentials.apiHash, {
    connectionRetries: 5,
    useWSS: false,
  })
  return client
}

export async function sendPhoneCode(
  client: TelegramClient,
  phone: string
): Promise<{ phoneCodeHash: string }> {
  await client.connect()
  const result = await client.sendCode(
    { apiId: client.apiId!, apiHash: client.apiHash! },
    phone
  )
  return { phoneCodeHash: result.phoneCodeHash }
}

export async function signInWithCode(
  client: TelegramClient,
  phone: string,
  phoneCodeHash: string,
  code: string
): Promise<Api.User> {
  const result = await client.invoke(
    new Api.auth.SignIn({
      phoneNumber: phone,
      phoneCodeHash,
      phoneCode: code,
    })
  )

  if (result instanceof Api.auth.AuthorizationSignUpRequired) {
    throw new Error("This phone number is not registered on Telegram")
  }

  const user = (result as Api.auth.Authorization).user as Api.User
  return user
}

export async function signInWith2FA(
  client: TelegramClient,
  password: string
): Promise<Api.User> {
  const result = await client.signInWithPassword(
    { apiId: client.apiId!, apiHash: client.apiHash! },
    { password: async () => password, onError: async () => true }
  )
  return result as Api.User
}

export function getSessionString(client: TelegramClient): string {
  return (client.session as StringSession).save()
}

export async function getConnectedClient(channelAccountId: string): Promise<TelegramClient | null> {
  const currentOwner = await getSessionOwner(channelAccountId)
  if (currentOwner && currentOwner !== workerId) {
    logger.debug({ channelAccountId, owner: currentOwner }, "Session owned by another worker")
    return null
  }

  if (activeClients.has(channelAccountId)) {
    const client = activeClients.get(channelAccountId)!
    if (client.connected) {
      await updateHeartbeat(channelAccountId)
      return client
    }
    activeClients.delete(channelAccountId)
    stopHeartbeat(channelAccountId)
  }

  const lockAcquired = await acquireSessionLock(channelAccountId)
  if (!lockAcquired) {
    logger.warn({ channelAccountId }, "Failed to acquire session lock")
    return null
  }

  try {
    const registered = await registerSession(channelAccountId)
    if (!registered) {
      await releaseSessionLock(channelAccountId)
      return null
    }

    const telegramSession = await prisma.telegramSession.findUnique({
      where: { channelAccountId },
    })

    if (!telegramSession || (telegramSession.status !== "connected" && telegramSession.status !== "active")) {
      await releaseSession(channelAccountId)
      return null
    }

    const apiIdStr = decryptSecret(telegramSession.apiId)
    const apiHash = decryptSecret(telegramSession.apiHash)

    const client = await createTelegramClient({
      apiId: parseInt(apiIdStr),
      apiHash: apiHash,
      phone: telegramSession.phone,
      sessionString: decryptSecret(telegramSession.sessionString),
    })

    await client.connect()

    if (await client.isUserAuthorized()) {
      activeClients.set(channelAccountId, client)
      startHeartbeat(channelAccountId)
      
      if (!activeListeners.has(channelAccountId)) {
        await attachListener(client, channelAccountId, telegramSession.workspaceId, telegramSession.phone)
      }

      return client
    }

    await releaseSession(channelAccountId)
    return null
  } finally {
    await releaseSessionLock(channelAccountId)
  }
}

export async function sendTelegramMessage(
  channelAccountId: string,
  chatId: string,
  text: string,
  media?: { url?: string; buffer?: Buffer; filename?: string; mimeType?: string }
): Promise<Api.Message | null> {
  return withCircuitBreaker(
    `telegram:${channelAccountId}`,
    async () => {
      const client = await getConnectedClient(channelAccountId)
      if (!client) {
        throw new Error("Telegram client not connected")
      }

      const peer = await client.getInputEntity(chatId)
      
      if (media) {
        let toUpload = media.buffer
        if (media.url && !toUpload) {
          const res = await fetch(media.url)
          if (res.ok) {
            toUpload = Buffer.from(await res.arrayBuffer())
          }
        }

        if (toUpload) {
          return client.sendFile(peer, {
            file: toUpload,
            caption: text,
            workers: 1,
          })
        }
      }

      const result = await client.sendMessage(peer, { message: text })
      return result
    },
    {
      config: { failureThreshold: 3, resetTimeout: 30000, timeout: 30000 },
      fallback: () => {
        logger.warn({ channelAccountId, chatId }, "Telegram circuit breaker open, message queued")
        return null
      }
    }
  )
}

export async function disconnectClient(channelAccountId: string): Promise<void> {
  stopHeartbeat(channelAccountId)
  
  const client = activeClients.get(channelAccountId)
  if (client) {
    try {
      await client.disconnect()
    } catch (err) {
      logger.error({ err, channelAccountId }, "Error disconnecting client")
    }
    activeClients.delete(channelAccountId)
  }
  activeListeners.delete(channelAccountId)
  await releaseSession(channelAccountId)
}

export async function stopAllListeners(): Promise<void> {
  for (const [id, client] of activeClients.entries()) {
    try {
      stopHeartbeat(id)
      await client.disconnect()
      await releaseSession(id)
    } catch (err) {
      logger.error({ err, channelAccountId: id }, "Error disconnecting client")
    }
  }
  activeClients.clear()
  activeListeners.clear()
  heartbeatIntervals.clear()
}

async function downloadMediaFromMessage(
  client: TelegramClient,
  message: Api.Message,
  workspaceId: string
): Promise<{ url: string; type: string } | null> {
  try {
    const media = message.media
    if (!media) return null

    let mimeType = "application/octet-stream"
    let extension = "bin"
    let isVoice = false
    let isSticker = false

    if (media instanceof Api.MessageMediaPhoto) {
      mimeType = "image/jpeg"
      extension = "jpg"
    } else if (media instanceof Api.MessageMediaDocument) {
      const doc = media.document as Api.Document
      if (!doc) return null
      
      mimeType = doc.mimeType || "application/octet-stream"
      
      if (doc.attributes) {
        for (const attr of doc.attributes) {
          if (attr instanceof Api.DocumentAttributeAudio && attr.voice) {
            isVoice = true
            mimeType = "audio/ogg"
            extension = "ogg"
          }
          if (attr instanceof Api.DocumentAttributeSticker) {
            isSticker = true
            mimeType = "image/webp"
            extension = "webp"
          }
        }
      }

      if (!isVoice && !isSticker) {
        if (mimeType.startsWith("image/")) extension = mimeType.split("/")[1] || "jpg"
        else if (mimeType.startsWith("audio/")) extension = mimeType.split("/")[1] || "mp3"
      }
    } else {
      return null
    }

    const buffer = await client.downloadMedia(media, {}).catch(err => {
      logger.error({ err, messageId: message.id }, "downloadMedia error")
      return null
    }) as Buffer | null
    
    if (!buffer || buffer.length === 0) {
      logger.warn({ messageId: message.id }, "downloadMedia returned empty buffer")
      return null
    }

    logger.debug({ size: buffer.length, mimeType, messageId: message.id }, "Downloaded media")

    if ((mimeType.startsWith("image/") || isSticker) && buffer.length < 200 * 1024) {
      const base64 = buffer.toString("base64")
      return { url: `data:${mimeType};base64,${base64}`, type: mimeType }
    }

    const filename = `telegram/${workspaceId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`
    const publicUrl = await uploadFile(buffer, filename, mimeType)

    return { url: publicUrl, type: mimeType }
  } catch (error) {
    logger.error({ error }, "Failed to download media")
    return null
  }
}

async function attachListener(
  client: TelegramClient,
  channelAccountId: string,
  workspaceId: string,
  phone: string
) {
  if (activeListeners.has(channelAccountId)) return

  const me = await client.getMe().catch(() => null)
  await client.getDialogs({ limit: 1 }).catch(() => null)
  logger.info({
    channelAccountId,
    workspaceId,
    user: (me as Api.User | null)?.username || (me as Api.User | null)?.firstName || phone,
  }, "Telegram listener attached")

  client.addEventHandler(async (event: NewMessageEvent) => {
    try {
      const message = event.message
      if (!message || message.out) return

      const chat = await message.getChat()
      if (!chat) return

      const chatId = chat.id.toString()
      const senderId = message.senderId?.toString()
      
      const session = await prisma.telegramSession.findUnique({
        where: { channelAccountId },
        select: { workspaceId: true, status: true }
      })

      if (!session || (session.status !== "connected" && session.status !== "active")) {
        logger.info({ channelAccountId }, "Session no longer connected, stopping listener")
        await disconnectClient(channelAccountId)
        return
      }

      logger.debug({ channelAccountId, workspaceId: session.workspaceId, chatId, senderId, messageId: message.id?.toString() }, "Inbound message")

      if (chat.className !== "User") {
        return
      }

      let contactName = "Unknown"
      let username: string | undefined
      let mediaUrl: string | undefined
      let mediaType: string | undefined

      const user = chat as Api.User
      contactName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || `User ${chatId}`
      username = user.username
      const userPhone = user.phone

      if (message.media) {
        const mediaInfo = await downloadMediaFromMessage(client, message, session.workspaceId)
        if (mediaInfo) {
          mediaUrl = mediaInfo.url
          mediaType = mediaInfo.type
        }
      }

      await enqueueInboundMessage({
        workspaceId: session.workspaceId,
        channelAccountId,
        provider: Provider.telegram,
        externalChatId: chatId,
        externalMessageId: message.id?.toString(),
        mediaGroupId: message.groupedId?.toString(),
        text: message.message || message.text || "",
        mediaUrl: mediaUrl || undefined,
        mediaType: mediaType || undefined,
        contactName,
        username,
        phone: userPhone,
        timestamp: message.date,
      })
    } catch (error) {
      logger.error({ error }, "Error enqueuing incoming message")
    }
  }, new NewMessage({}))

  activeListeners.add(channelAccountId)
}

export async function startMessageListener(channelAccountId: string): Promise<void> {
  if (activeListeners.has(channelAccountId)) {
    const existing = activeClients.get(channelAccountId)
    if (existing?.connected) return
    activeListeners.delete(channelAccountId)
  }

  const client = await getConnectedClient(channelAccountId)
  if (!client) {
    logger.error({ channelAccountId }, "Cannot start listener: client not connected")
    return
  }

  const telegramSession = await prisma.telegramSession.findUnique({
    where: { channelAccountId },
  })

  if (!telegramSession || (telegramSession.status !== "connected" && telegramSession.status !== "active")) return

  await attachListener(client, channelAccountId, telegramSession.workspaceId, telegramSession.phone)
}

export async function initializeAllClients(): Promise<void> {
  logger.info("Re-initializing Telegram clients...")
  await stopAllListeners()

  const sessions = await prisma.telegramSession.findMany({
    where: { 
      status: { in: ["connected", "active"] }
    },
  })

  for (const session of sessions) {
    try {
      await startMessageListener(session.channelAccountId)
      logger.info({ channelAccountId: session.channelAccountId }, "Started listener")
    } catch (error) {
      logger.error({ error, channelAccountId: session.channelAccountId }, "Failed to start listener")
    }
  }
}

let healthCheckInterval: NodeJS.Timeout | null = null

export async function startHealthCheck(intervalMs: number = 60000): Promise<void> {
  if (healthCheckInterval) return
  
  healthCheckInterval = setInterval(async () => {
    for (const [channelAccountId, client] of activeClients.entries()) {
      try {
        if (!client.connected) {
          logger.info({ channelAccountId }, "Client disconnected, reconnecting")
          activeClients.delete(channelAccountId)
          activeListeners.delete(channelAccountId)
          stopHeartbeat(channelAccountId)
          await startMessageListener(channelAccountId)
        }
      } catch (error) {
        logger.error({ error, channelAccountId }, "Health check failed")
      }
    }
  }, intervalMs)
}

export function stopHealthCheck(): void {
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval)
    healthCheckInterval = null
  }
}

export function getActiveConnectionsCount(): number {
  return activeClients.size
}

export function getActiveListenersCount(): number {
  return activeListeners.size
}

export async function getMe(client: TelegramClient): Promise<Api.User> {
  const me = await client.getMe()
  return me as Api.User
}

export async function syncTelegramHistory(channelAccountId: string, workspaceId: string): Promise<void> {
  const client = await getConnectedClient(channelAccountId)
  if (!client) return

  logger.info({ channelAccountId }, "Starting history sync")

  try {
    const dialogs = await client.getDialogs({ limit: 50 })
    for (const dialog of dialogs) {
      if (dialog.entity instanceof Api.User) {
        const user = dialog.entity
        const chatId = user.id.toString()
        const contactName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || `User ${chatId}`
        
        const messages = await client.getMessages(user, { limit: 50 })
        for (const message of messages) {
          if (!message.message && !message.media) continue
          
          await enqueueInboundMessage({
            workspaceId,
            channelAccountId,
            provider: Provider.telegram,
            externalChatId: chatId,
            externalMessageId: message.id.toString(),
            mediaGroupId: message.groupedId?.toString(),
            text: message.message || "",
            contactName,
            username: user.username,
            phone: user.phone,
            timestamp: message.date,
          })
        }
      }
    }
    
    await prisma.telegramSession.update({
      where: { channelAccountId },
      data: { lastSyncAt: new Date() }
    })
    
    logger.info({ channelAccountId }, "History sync completed")
  } catch (err) {
    logger.error({ err, channelAccountId }, "History sync failed")
  }
}

export async function getAllActiveSessions(): Promise<Array<{ channelAccountId: string; workerId: string; status: string }>> {
  const keys = await redis.keys(`${TELEGRAM_CLIENT_PREFIX}*`)
  const sessions: Array<{ channelAccountId: string; workerId: string; status: string }> = []
  
  for (const key of keys) {
    const state = await redis.get<TelegramSessionState>(key as string)
    if (state) {
      const channelAccountId = (key as string).replace(TELEGRAM_CLIENT_PREFIX, "")
      sessions.push({
        channelAccountId,
        workerId: state.workerId,
        status: state.status,
      })
    }
  }
  
  return sessions
}

let isShuttingDown = false

export async function gracefulShutdown(): Promise<void> {
  if (isShuttingDown) return
  isShuttingDown = true
  
  logger.info({ workerId }, "Telegram client graceful shutdown started")
  
  stopHealthCheck()
  
  const disconnectPromises: Promise<void>[] = []
  
  for (const [channelAccountId, client] of activeClients.entries()) {
    disconnectPromises.push(
      (async () => {
        try {
          stopHeartbeat(channelAccountId)
          await client.disconnect()
          await releaseSession(channelAccountId)
          logger.info({ channelAccountId }, "Client disconnected gracefully")
        } catch (err) {
          logger.error({ err, channelAccountId }, "Error during graceful disconnect")
        }
      })()
    )
  }
  
  await Promise.allSettled(disconnectPromises)
  
  activeClients.clear()
  activeListeners.clear()
  heartbeatIntervals.forEach(interval => clearInterval(interval))
  heartbeatIntervals.clear()
  
  logger.info({ workerId }, "Telegram client graceful shutdown completed")
}

export function getShutdownStatus(): boolean {
  return isShuttingDown
}

if (typeof process !== 'undefined' && process.on) {
  const shutdownHandler = () => {
    gracefulShutdown().catch(err => {
      logger.error({ err }, "Error during shutdown")
    })
  }
  
  process.on('SIGTERM', shutdownHandler)
  process.on('SIGINT', shutdownHandler)
}
