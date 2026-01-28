/**
 * Telegram Utility Functions
 * Generic utilities for Telegram operations
 */

import { Redis } from "ioredis"
import { logger } from "./logger"
import { TelegramTimeoutError } from "./telegram/errors/telegram-errors"

export { TelegramTimeoutError }

export interface TelegramResponseFilter<T = unknown> {
  (data: T): boolean
}

export async function waitForTelegramResponse<T = unknown>(
  subscriber: Redis,
  channel: string,
  filter: TelegramResponseFilter<T>,
  timeoutMs: number = 30000
): Promise<T> {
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
          subscriber.removeListener("message", handler)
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
          const data = JSON.parse(message) as T
          logger.debug({ channel, data }, "Received Telegram response")
          if (filter(data)) {
            logger.info({ channel, data }, "Filter matched, resolving")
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
      subscriber.on("message", handler)
    } catch (error) {
      cleanup()
      reject(new Error(`Failed to set up message listener: ${error instanceof Error ? error.message : "Unknown error"}`))
    }
  })
}

export async function waitForTelegramResponseNullable<T = unknown>(
  subscriber: Redis,
  channel: string,
  filter: TelegramResponseFilter<T>,
  timeoutMs: number = 30000
): Promise<T | null> {
  try {
    return await waitForTelegramResponse(subscriber, channel, filter, timeoutMs)
  } catch (error) {
    if (error instanceof TelegramTimeoutError) {
      return null
    }
    throw error
  }
}
