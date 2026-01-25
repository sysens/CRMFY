import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { safeRedisPublish, withTelegramPrefix } from '../utils/redis'
import { activeClients } from '../state'
import { GetMeData } from '../utils/types'
import type { Redis } from 'ioredis'

export async function handleGetMe(publisher: Redis | null, data: GetMeData) {
  const { channelAccountId, requestId } = data

  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    const me = (await client.getMe()) as Api.User

    await safeRedisPublish(
      publisher,
      withTelegramPrefix('telegram:user-info'),
      JSON.stringify({
        requestId,
        success: true,
        user: {
          id: me.id.toString(),
          firstName: me.firstName,
          lastName: me.lastName,
          username: me.username,
          phone: me.phone,
        },
      })
    )
  } catch (error) {
    logger.error('Failed to fetch telegram user info:', error)
    await safeRedisPublish(
      publisher,
      withTelegramPrefix('telegram:user-info'),
      JSON.stringify({
        requestId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    )
  }
}
