import { Api } from 'telegram'
import type { Redis } from 'ioredis'
import { safeRedisPublish, telegramChannels } from './redis'

/**
 * Tells the CRM whether a customer is online. The last seen time is sent only when Telegram gives
 * the exact one: customers who hide it are reported as "recently" or "last week".
 */
export async function publishUserStatusSnapshot(
  publisher: Redis | null,
  params: {
    channelAccountId: string
    workspaceId: string
    userId: string
    status: Api.TypeUserStatus | undefined
  }
): Promise<void> {
  const { status } = params
  if (!status) return

  await safeRedisPublish(
    publisher,
    telegramChannels.message,
    JSON.stringify({
      type: 'user_status',
      channelAccountId: params.channelAccountId,
      workspaceId: params.workspaceId,
      userId: params.userId,
      isOnline: status instanceof Api.UserStatusOnline,
      lastSeen: status instanceof Api.UserStatusOffline ? status.wasOnline : undefined,
      timestamp: Date.now(),
    })
  )
}
