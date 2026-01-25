import { logger } from '../utils/logger'
import { safeRedisPublish, withTelegramPrefix } from '../utils/redis'
import { activeClients, healthCheckIntervals } from '../state'
import { DisconnectData } from '../utils/types'
import type { Redis } from 'ioredis'

export async function handleDisconnect(publisher: Redis | null, data: DisconnectData) {
  const { channelAccountId } = data

  try {
    const client = activeClients.get(channelAccountId)
    if (client) {
      try {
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

      logger.info(`Disconnected: ${channelAccountId}`)
    }

    await safeRedisPublish(
      publisher,
      withTelegramPrefix('telegram:disconnect-response'),
      JSON.stringify({
        channelAccountId,
        success: true,
      })
    )
  } catch (error) {
    await safeRedisPublish(
      publisher,
      withTelegramPrefix('telegram:disconnect-response'),
      JSON.stringify({
        channelAccountId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    )
  }
}
