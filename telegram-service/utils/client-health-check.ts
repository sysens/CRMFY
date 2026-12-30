import type { TelegramClient } from 'telegram'
import type { Redis } from 'ioredis'
import { activeClients, healthCheckIntervals } from '../state'
import { assertSessionAuthorized, connectClient } from './client-connection'
import { isAuthError } from './error-handler'
import { logger } from './logger'
import { handleSessionTerminated } from './session-handler'
import type { TelegramUpdatesCatchUp } from './updates-catch-up'

/**
 * Reconnects the account's client when needed and ends the session only when Telegram says it is
 * no longer valid. Temporary errors keep the account connected until the next check.
 */
export function startClientHealthCheck(params: {
  client: TelegramClient
  channelAccountId: string
  workspaceId: string
  publisher: Redis | null
  catchUp: TelegramUpdatesCatchUp
}): void {
  const { client, channelAccountId, workspaceId, publisher, catchUp } = params
  let running = false

  const stop = () => {
    clearInterval(interval)
    if (healthCheckIntervals.get(channelAccountId) === interval) {
      healthCheckIntervals.delete(channelAccountId)
    }
  }

  const check = async (): Promise<void> => {
    const currentClient = activeClients.get(channelAccountId)
    if (!currentClient) {
      stop()
      return
    }

    try {
      if (!currentClient.connected) {
        logger.warn(`Client ${channelAccountId} disconnected, attempting reconnect...`)
        if (currentClient === client) catchUp.markGap('healthcheck-reconnect')
        await connectClient(currentClient)
      }
      await assertSessionAuthorized(currentClient)
    } catch (error) {
      logger.error(`Health check failed for ${channelAccountId}:`, error)
      if (isAuthError(error)) {
        stop()
        await handleSessionTerminated({ channelAccountId, workspaceId, reason: 'session_revoked', publisher })
      }
      return
    }

    // Retry a pending catch-up or advance the committed updates state.
    if (currentClient === client) {
      await catchUp.tick()
    }
  }

  const interval: NodeJS.Timeout = setInterval(() => {
    // A slow reconnect can outlast the interval.
    if (running) return
    running = true
    check()
      .catch((error: unknown) => logger.error(`Health check failed for ${channelAccountId}:`, error))
      .finally(() => {
        running = false
      })
  }, Number(process.env.TELEGRAM_HEALTHCHECK_INTERVAL_MS || 60000))

  healthCheckIntervals.set(channelAccountId, interval)
}
