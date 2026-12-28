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

type ResponseListener = {
  filter: TelegramResponseFilter
  resolve: (value: TelegramResponse) => void
}

export type TelegramWaitResult =
  | { ok: true; response: TelegramResponse }
  | { ok: false; reason: "timeout"; error: TelegramTimeoutError }

let subscriber: Redis | null = null
let subscriberInitializing: Promise<Redis | null> | null = null
const persistentChannels = new Set<string>()
const subscribedChannels = new Set<string>()
const responseListeners = new Map<string, Map<string, ResponseListener>>()
let sharedMessageHandlerBound = false

function detachSharedMessageHandler(currentSubscriber: Redis | null): void {
  if (!currentSubscriber || !sharedMessageHandlerBound) return
  currentSubscriber.removeListener("message", handleSharedMessage)
  sharedMessageHandlerBound = false
}

function attachSharedMessageHandler(currentSubscriber: Redis): void {
  if (sharedMessageHandlerBound) return
  currentSubscriber.on("message", handleSharedMessage)
  sharedMessageHandlerBound = true
}

function handleSharedMessage(incomingChannel: string, message: string): void {
  const listeners = responseListeners.get(incomingChannel)
  if (!listeners || listeners.size === 0) return

  let data: TelegramResponse
  try {
    data = JSON.parse(message) as TelegramResponse
  } catch (error) {
    logger.warn({ err: error, channel: incomingChannel }, "Failed to parse Telegram response")
    return
  }

  for (const [listenerId, listener] of Array.from(listeners.entries())) {
    try {
      if (!listener.filter(data)) continue
      listeners.delete(listenerId)
      listener.resolve(data)
    } catch (error) {
      logger.warn({ err: error, channel: incomingChannel }, "Telegram response listener failed")
    }
  }

  if (listeners.size === 0) {
    responseListeners.delete(incomingChannel)
  }
}

async function subscribeChannel(sub: Redis, channel: string, persistent: boolean = false): Promise<void> {
  if (persistent) {
    persistentChannels.add(channel)
  }

  if (subscribedChannels.has(channel)) return

  await sub.subscribe(channel)
  subscribedChannels.add(channel)
}

async function unsubscribeChannelIfUnused(channel: string): Promise<void> {
  if (persistentChannels.has(channel)) return
  if ((responseListeners.get(channel)?.size ?? 0) > 0) return
  if (!subscriber) return
  if (!subscribedChannels.has(channel)) return

  try {
    await subscriber.unsubscribe(channel)
  } catch (error) {
    logger.warn({ err: error, channel }, "Failed to unsubscribe Telegram Redis response channel")
    return
  }

  subscribedChannels.delete(channel)
}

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

  if (subscriber && subscriber.status !== "end") {
    return subscriber
  }

  const url = getRedisUrl()
  if (!url) {
    return null
  }

  subscriberInitializing = (async () => {
    let newSubscriber: Redis | null = null
    try {
      newSubscriber = createRedisConnection(url, {
        lazyConnect: true,
        retryStrategy: true,
        connectionName: "telegram-subscriber",
      })

      await newSubscriber.connect()
      attachSharedMessageHandler(newSubscriber)

      subscriber = newSubscriber
      return subscriber
    } catch (error) {
      logger.warn({ err: error }, "Failed to connect Redis subscriber for Telegram")
      // Don't leave the failed connection reconnecting in the background; callers retry
      // with a fresh connection (the bridge has its own backoff).
      newSubscriber?.disconnect()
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

  await Promise.all(channels.map((channel) => subscribeChannel(sub, channel, true)))
  logger.info({ channels, count: channels.length }, "Subscribed to Telegram channels")
}

export async function createResponseWait(
  channel: string,
  filter: TelegramResponseFilter,
  timeoutMs: number = TIMEOUT.DEFAULT
): Promise<{
  promise: Promise<TelegramResponse>
  result: Promise<TelegramWaitResult>
  cancel: () => Promise<void>
}> {
  logger.debug({ channel, timeoutMs }, "[Telegram Redis] waitForResponse started")

  const sub = await ensureSubscriber()
  if (!sub) {
    throw new TelegramConnectionError(`Failed to subscribe to ${channel}`)
  }

  try {
    await subscribeChannel(sub, channel)
  } catch (error) {
    logger.error({ err: error, channel }, "[Telegram Redis] Failed to subscribe for response wait")
    throw new TelegramConnectionError(`Failed to subscribe to ${channel}`)
  }

  const listenerId = `${channel}:${Date.now()}:${Math.random().toString(36).slice(2)}`
  let timeoutId: NodeJS.Timeout | null = null
  let settled = false

  const cleanup = async () => {
    if (timeoutId) {
      clearTimeout(timeoutId)
      timeoutId = null
    }

    const listeners = responseListeners.get(channel)
    if (listeners) {
      listeners.delete(listenerId)
      if (listeners.size === 0) {
        responseListeners.delete(channel)
      }
    }

    await unsubscribeChannelIfUnused(channel)
  }

  const result = new Promise<TelegramWaitResult>((resolve) => {
    timeoutId = setTimeout(async () => {
      if (settled) return
      settled = true
      await cleanup()
      logger.warn({ channel, timeoutMs }, "[Telegram Redis] Response wait timed out")
      resolve({
        ok: false,
        reason: "timeout",
        error: new TelegramTimeoutError(channel, timeoutMs),
      })
    }, timeoutMs)

    const listeners = responseListeners.get(channel) ?? new Map<string, ResponseListener>()
    listeners.set(listenerId, {
      filter,
      resolve: (data) => {
        if (settled) return
        settled = true
        cleanup().catch(() => {})
        resolve({ ok: true, response: data })
      },
    })
    responseListeners.set(channel, listeners)
  })

  const promise = result.then((value) => {
    if (value.ok) return value.response
    throw value.error
  })
  void promise.catch(() => {})

  return {
    promise,
    result,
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
    detachSharedMessageHandler(subscriber)
    responseListeners.clear()
    subscribedChannels.clear()
    persistentChannels.clear()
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
