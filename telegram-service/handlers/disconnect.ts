import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients, healthCheckIntervals } from '../state'
import { DisconnectData } from '../utils/types'
import type { Redis } from 'ioredis'

export async function handleDisconnect(publisher: Redis | null, data: DisconnectData) {
  const { channelAccountId, logOut = false } = data

  try {
    const client = activeClients.get(channelAccountId)
    if (client) {
      try {
        if (logOut) {
          logger.info(`Logging out client ${channelAccountId} (will remove from Telegram devices)`)
          await client.invoke(new (await import('telegram')).Api.auth.LogOut())
        }
        await client.disconnect()
      } catch (error) {
        logger.warn(`Error during client disconnect for ${channelAccountId}:`, error)
      }

      activeClients.delete(channelAccountId)

      const interval = healthCheckIntervals.get(channelAccountId)
      if (interval) {
        clearInterval(interval)
        healthCheckIntervals.delete(channelAccountId)
      }

      logger.info(`Disconnected: ${channelAccountId}${logOut ? ' (logged out)' : ''}`)
    }

    await safeRedisPublish(
      publisher,
      telegramChannels.disconnectResponse,
      JSON.stringify({
        channelAccountId,
        success: true,
      })
    )
  } catch (error) {
    await safeRedisPublish(
      publisher,
      telegramChannels.disconnectResponse,
      JSON.stringify({
        channelAccountId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    )
  }
}
