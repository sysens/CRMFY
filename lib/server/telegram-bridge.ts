import { Redis } from "ioredis"
import { logger } from "./logger"
import { enqueueInboundMessage } from "./inbound"

let subscriber: Redis | null = null
let publisher: Redis | null = null

export async function startTelegramBridge() {
  if (subscriber) return

  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    logger.warn("REDIS_URL not configured, Telegram bridge disabled")
    return
  }

  try {
    subscriber = new Redis(redisUrl, {
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        if (times > 3) return null
        return Math.min(times * 200, 2000)
      },
    })

    publisher = new Redis(redisUrl, {
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        if (times > 3) return null
        return Math.min(times * 200, 2000)
      },
    })

    // Wait for connections
    await Promise.all([
      new Promise((resolve, reject) => {
        subscriber!.once('ready', resolve)
        subscriber!.once('error', reject)
      }),
      new Promise((resolve, reject) => {
        publisher!.once('ready', resolve)
        publisher!.once('error', reject)
      })
    ])
    // Subscribe to all Telegram channels
    subscriber.subscribe(
      "telegram:message",
      "telegram:sent",
      "telegram:auth-response",
      "telegram:sync-complete",
      "telegram:user-info",
      "telegram:disconnect-response",
      (err) => {
        if (err) {
          logger.error({ err }, "Failed to subscribe to Telegram channels")
        } else {
          logger.info("Subscribed to all Telegram channels")
        }
      }
    )

    subscriber.on("message", async (channel, message) => {
      try {
        const data = JSON.parse(message)

        switch (channel) {
          case "telegram:message":
            await handleInboundMessage(data)
            break
          case "telegram:sent":
            await handleSentStatus(data)
            break
          case "telegram:auth-response":
            logger.info({ data }, "Telegram auth response")
            break
          case "telegram:sync-complete":
            logger.info({ data }, "Telegram history sync complete")
            break
          case "telegram:user-info":
            logger.info({ data }, "Telegram user info")
            break
          case "telegram:disconnect-response":
            logger.info({ data }, "Telegram disconnect response")
            break
        }
      } catch (error) {
        logger.error({ err: error, channel }, "Failed to process Telegram message")
      }
    })
  } catch (error) {
    logger.error({ err: error }, "Failed to initialize Telegram bridge")
    subscriber = null
    publisher = null
  }

  logger.info("[telegram] Bridge started (listening to microservice)")
}

async function handleInboundMessage(data: any) {
  await enqueueInboundMessage({
    workspaceId: data.workspaceId,
    channelAccountId: data.channelAccountId,
    provider: "telegram",
    externalChatId: data.chatId,
    externalMessageId: data.messageId,
    text: data.text,
    timestamp: data.timestamp,
  })

  logger.info({ chatId: data.chatId, isHistory: data.isHistory }, "Telegram message received")
}

async function handleSentStatus(data: any) {
  logger.info({ messageId: data.messageId, success: data.success }, "Telegram message sent")
  
  // Update message status in database if needed
  // const { prisma } = await import("./db")
  // await prisma.message.update({
  //   where: { id: data.messageId },
  //   data: { 
  //     status: data.success ? 'sent' : 'failed',
  //     externalMessageId: data.externalMessageId 
  //   }
  // })
}

// ============================================
// PUBLIC API FUNCTIONS
// ============================================

export async function sendTelegramMessage(
  channelAccountId: string,
  chatId: string,
  text: string,
  messageId: string,
  media?: { url: string; type: string }
) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:send", JSON.stringify({
    channelAccountId,
    chatId,
    text,
    messageId,
    media,
  }))

  logger.info({ channelAccountId, chatId }, "Telegram message queued")
}

export async function createTelegramAuthSession(sessionId: string) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:auth", JSON.stringify({
    action: "create-client",
    sessionId,
  }))

  logger.info({ sessionId }, "Telegram auth session created")
}

export async function sendTelegramPhoneCode(sessionId: string, phone: string) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:auth", JSON.stringify({
    action: "send-code",
    sessionId,
    phone,
  }))

  logger.info({ sessionId, phone }, "Telegram phone code requested")
}

export async function signInTelegram(
  sessionId: string,
  phone: string,
  phoneCodeHash: string,
  code: string
) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:auth", JSON.stringify({
    action: "sign-in",
    sessionId,
    phone,
    phoneCodeHash,
    code,
  }))

  logger.info({ sessionId }, "Telegram sign-in requested")
}

export async function signInTelegram2FA(sessionId: string, password: string) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:auth", JSON.stringify({
    action: "sign-in-2fa",
    sessionId,
    password,
  }))

  logger.info({ sessionId }, "Telegram 2FA sign-in requested")
}

export async function syncTelegramHistory(
  channelAccountId: string,
  workspaceId: string,
  chatId: string,
  limit: number = 100
) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:sync-history", JSON.stringify({
    channelAccountId,
    workspaceId,
    chatId,
    limit,
  }))

  logger.info({ channelAccountId, chatId, limit }, "Telegram history sync requested")
}

export async function getTelegramUserInfo(channelAccountId: string, requestId: string) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:get-me", JSON.stringify({
    channelAccountId,
    requestId,
  }))

  logger.info({ channelAccountId, requestId }, "Telegram user info requested")
}

export async function disconnectTelegramClient(channelAccountId: string) {
  if (!publisher) {
    throw new Error("Telegram bridge not initialized")
  }

  await publisher.publish("telegram:disconnect", JSON.stringify({
    channelAccountId,
  }))

  logger.info({ channelAccountId }, "Telegram disconnect requested")
}

export function stopTelegramBridge() {
  if (subscriber) {
    subscriber.quit()
    subscriber = null
  }
  if (publisher) {
    publisher.quit()
    publisher = null
  }
}
