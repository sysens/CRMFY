import { Redis } from "ioredis"
import { logger } from "./logger"

let publisher: Redis | null = null
let subscriber: Redis | null = null

const REDIS_URL = process.env.REDIS_URL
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
  if (!subscriber && REDIS_URL) {
    try {
      subscriber = new Redis(REDIS_URL, {
        tls: REDIS_URL.includes('upstash.io') ? { rejectUnauthorized: false } : 
             REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
        maxRetriesPerRequest: 3,
        retryStrategy: (times) => {
          if (times > 3) return null
          return Math.min(times * 100, 3000)
        },
        lazyConnect: true,
      })

      await subscriber.connect()
      await subscriber.subscribe("telegram:auth-response", "telegram:sent", "telegram:user-info")
    } catch (error) {
      logger.warn({ err: error }, "Failed to connect Redis subscriber for Telegram")
      subscriber = null
    }
  }
  return subscriber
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
  requestId?: string
  user?: TelegramUserInfo
}

interface TelegramUserInfo {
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
  if (!sub) throw new Error("Redis not configured")

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup()
      reject(new TelegramTimeoutError(channel, timeoutMs))
    }, timeoutMs)

    const handler = (ch: string, message: string) => {
      if (ch === channel) {
        try {
          const data = JSON.parse(message)
          if (filter(data)) {
            cleanup()
            resolve(data)
          }
        } catch {
          // ignore parse errors
        }
      }
    }

    const cleanup = () => {
      clearTimeout(timeout)
      sub.removeListener("message", handler)
    }

    sub.on("message", handler)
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

  await pub.publish("telegram:auth", JSON.stringify({
    action: "create-client",
    sessionId,
    phone: credentials.phone
  }))

  const response = await waitForResponse(
    "telegram:auth-response", 
    (data) => data.sessionId === sessionId,
    AUTH_TIMEOUT_MS
  )

  if (!response.success) {
    throw new Error(response.error || "Failed to create client")
  }

  return { sessionId, phone: credentials.phone }
}

export async function sendPhoneCode(client: TelegramClientStub, phone: string) {
  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  await pub.publish("telegram:auth", JSON.stringify({
    action: "send-code",
    sessionId: client.sessionId,
    phone
  }))

  const response = await waitForResponse(
    "telegram:auth-response", 
    (data) => data.sessionId === client.sessionId && data.action === 'code-sent',
    AUTH_TIMEOUT_MS
  )

  if (!response.success) {
    throw new Error(response.error || "Failed to send code")
  }

  return { phoneCodeHash: "hash-handled-by-service" }
}

export async function signInWithCode(
  client: TelegramClientStub,
  phone: string,
  phoneCodeHash: string,
  code: string
) {
  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  await pub.publish("telegram:auth", JSON.stringify({
    action: "sign-in",
    sessionId: client.sessionId,
    phone,
    phoneCodeHash,
    code
  }))

  const response = await waitForResponse(
    "telegram:auth-response", 
    (data) => data.sessionId === client.sessionId && (data.action === 'signed-in' || !!data.error),
    AUTH_TIMEOUT_MS
  )

  if (!response.success) {
      if (response.error?.includes("SESSION_PASSWORD_NEEDED")) {
        const err = new Error("SESSION_PASSWORD_NEEDED") as Error & { errorMessage: string }
        err.errorMessage = "SESSION_PASSWORD_NEEDED"
        throw err
      }
    throw new Error(response.error || "Failed to sign in")
  }

  if (response.sessionString) {
    client.sessionString = response.sessionString
  }

  return {
    id: "unknown",
    username: "",
    firstName: "Telegram User",
    lastName: ""
  }
}

export async function signInWith2FA(
  client: TelegramClientStub,
  password: string
) {
  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  await pub.publish("telegram:auth", JSON.stringify({
    action: "sign-in-2fa",
    sessionId: client.sessionId,
    password
  }))

  const response = await waitForResponse(
    "telegram:auth-response", 
    (data) => data.sessionId === client.sessionId && (data.action === 'signed-in' || !!data.error),
    AUTH_TIMEOUT_MS
  )

  if (!response.success) {
    throw new Error(response.error || "Failed to sign in with 2FA")
  }

  if (response.sessionString) {
    client.sessionString = response.sessionString
  }

  return {
    id: "unknown",
    username: "",
    firstName: "Telegram User",
    lastName: ""
  }
}

export function getSessionString(client: TelegramClientStub): string {
  return client.sessionString || ""
}

// ==========================================
// Message Functions
// ==========================================

export async function sendTelegramMessage(
  channelAccountId: string,
  chatId: string,
  text: string
) {
  const pub = getPublisher()
  if (!pub) throw new Error("Redis not configured")

  const messageId = `msg-${Date.now()}-${Math.random()}`

  await pub.publish("telegram:send", JSON.stringify({
    channelAccountId,
    chatId,
    text,
    messageId
  }))

  return { id: messageId }
}

// ==========================================
// Info Functions
// ==========================================

// Deprecated: No local clients in bridge mode
export async function getConnectedClient(channelAccountId: string) {
  return { isConnected: true }
}

// This now fetches from service via Redis, expects channelAccountId as arg
// Overloaded to support old usage (client object) but will fail or return dummy
export async function getMe(arg: string | TelegramClientStub): Promise<TelegramUserInfo | null> {
  if (typeof arg === 'string') {
    const channelAccountId = arg
    const cacheKey = `telegram:user-info:${channelAccountId}`
    const pub = getPublisher()
    if (!pub) throw new Error("Redis not configured")

    const cached = await pub.get(cacheKey)
    if (cached) {
      try {
        return JSON.parse(cached) as TelegramUserInfo
      } catch {
        // ignore parse error
      }
    }

    const requestId = `req-${Date.now()}`
    await pub.publish("telegram:get-me", JSON.stringify({
      channelAccountId,
      requestId
    }))

    const response = await waitForResponse("telegram:user-info", (data) => data.requestId === requestId)
    if (!response.success) throw new Error(response.error)
    
    if (response.user) {
      await pub.setex(cacheKey, USER_INFO_CACHE_TTL, JSON.stringify(response.user))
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
    if (subscriber) {
      logger.info("Telegram bridge initialized")
    } else {
      logger.warn("Telegram bridge not initialized: Redis not configured")
    }
  } catch (error) {
    logger.warn({ err: error }, "Telegram bridge initialization failed (Redis unavailable)")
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

  await pub.publish("telegram:sync-history", JSON.stringify({
    channelAccountId,
    workspaceId
  }))

  logger.info({ channelAccountId, workspaceId }, "[telegram] History sync requested")
}
