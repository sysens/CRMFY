/**
 * Redis Subscriber
 *
 * Telegram uchun Redis subscriber management
 */

import type { Redis } from "ioredis"

import { logger } from "../../logger"
import { createRedisConnection, getRedisUrl } from "./connection"
import { TelegramConnectionError, TelegramTimeoutError } from "../errors/telegram-errors"
import { TIMEOUT } from "../config/constants"
import type { TelegramResponse, TelegramResponseFilter } from "../types"

let subscriber: Redis | null = null
let subscriberInitializing: Promise<Redis | null> | null = null

/**
 * Ensure Subscriber is Connected
 *
 * Singleton pattern with promise caching to prevent duplicate connections
 *
 * @returns Redis subscriber instance or null
 */
export async function ensureSubscriber(): Promise<Redis | null> {
  if (subscriberInitializing) {
    return subscriberInitializing
  }

  if (subscriber) {
    return subscriber
  }

  const url = getRedisUrl()
  if (!url) {
    return null
  }

  subscriberInitializing = (async () => {
    try {
      const newSubscriber = createRedisConnection(url, {
        lazyConnect: true,
        retryStrategy: true,
        connectionName: "telegram-subscriber",
      })

      await newSubscriber.connect()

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

/**
 * Subscribe to long-lived channels used by the bridge.
 */
export async function subscribeToChannels(channels: string[]): Promise<void> {
  const sub = await ensureSubscriber()
  if (!sub) {
    throw new TelegramConnectionError("Redis subscriber not available")
  }

  await sub.subscribe(...channels)
  logger.info({ channels, count: channels.length }, "Subscribed to Telegram channels")
}

async function createEphemeralSubscriber(channel: string): Promise<Redis> {
  const url = getRedisUrl()
  if (!url) {
    throw new TelegramConnectionError("Redis subscriber not available")
  }

  const sub = createRedisConnection(url, {
    lazyConnect: true,
    retryStrategy: true,
    connectionName: `telegram-response-${Date.now()}`,
  })

  try {
    await sub.connect()
    await sub.subscribe(channel)
    return sub
  } catch (error) {
    await sub.quit().catch(() => {})
    throw error
  }
}

export async function createResponseWait(
  channel: string,
  filter: TelegramResponseFilter,
  timeoutMs: number = TIMEOUT.DEFAULT
): Promise<{
  promise: Promise<TelegramResponse>
  cancel: () => Promise<void>
}> {
  logger.info({ channel, timeoutMs }, "[Telegram Redis] waitForResponse started")

  let sub: Redis
  try {
    sub = await createEphemeralSubscriber(channel)
  } catch (error) {
    logger.error({ err: error, channel }, "[Telegram Redis] Failed to subscribe for response wait")
    throw new TelegramConnectionError(`Failed to subscribe to ${channel}`)
  }

  let handler: ((incomingChannel: string, message: string) => void) | null = null
  let timeoutId: NodeJS.Timeout | null = null
  let settled = false

  const cleanup = async () => {
    if (timeoutId) {
      clearTimeout(timeoutId)
      timeoutId = null
    }

    if (handler) {
      try {
        sub.removeListener("message", handler)
      } catch (error) {
        logger.warn({ err: error }, "Failed to remove Telegram Redis response listener")
      }
      handler = null
    }

    try {
      await sub.unsubscribe(channel)
    } catch (error) {
      logger.warn({ err: error, channel }, "Failed to unsubscribe Telegram Redis response channel")
    }

    await sub.quit().catch(() => {})
  }

  const promise = new Promise<TelegramResponse>((resolve, reject) => {
    timeoutId = setTimeout(async () => {
      if (settled) return
      settled = true
      await cleanup()
      logger.error({ channel, timeoutMs }, "[Telegram Redis] Response wait timed out")
      reject(new TelegramTimeoutError(channel, timeoutMs))
    }, timeoutMs)

    handler = (incomingChannel: string, message: string) => {
      if (settled || incomingChannel !== channel) {
        return
      }

      try {
        const data = JSON.parse(message) as TelegramResponse
        if (!filter(data)) {
          return
        }

        settled = true
        cleanup().catch(() => {})
        resolve(data)
      } catch (error) {
        logger.warn({ err: error, channel }, "Failed to parse Telegram response")
      }
    }

    sub.on("message", handler)
  })

  return {
    promise,
    cancel: cleanup,
  }
}

/**
 * Wait for a single response on a dedicated temporary subscriber.
 *
 * Per-request subscribers avoid cross-request unsubscribe races.
 */
export async function waitForResponse(
  channel: string,
  filter: TelegramResponseFilter,
  timeoutMs: number = TIMEOUT.DEFAULT
): Promise<TelegramResponse> {
  const wait = await createResponseWait(channel, filter, timeoutMs)
  return wait.promise
}

/**
 * Close the shared bridge subscriber connection.
 */
export async function closeSubscriber(): Promise<void> {
  if (subscriber) {
    await subscriber.quit()
    subscriber = null
  }
}

/**
 * Check if the shared bridge subscriber is connected.
 */
export function isSubscriberConnected(): boolean {
  return subscriber?.status === "ready"
}
