import { Api } from 'telegram'
import type { Redis } from 'ioredis'
import { safeRedisPublish, telegramChannels } from './redis'

/** Customers who hide their last seen time: Telegram gives only the period. */
const LAST_SEEN_PERIODS: Record<string, string | undefined> = {
  UserStatusRecently: 'recently',
  UserStatusLastWeek: 'week',
  UserStatusLastMonth: 'month',
  UserStatusEmpty: 'long_ago',
}

/**
 * Tells the CRM whether a customer is online. For an online customer the last seen time is the
 * moment when the status expires: Telegram does not always report that the customer left.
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
      lastSeen:
        status instanceof Api.UserStatusOffline
          ? status.wasOnline
          : status instanceof Api.UserStatusOnline
            ? status.expires
            : undefined,
      lastSeenPeriod: LAST_SEEN_PERIODS[status.className],
      timestamp: Date.now(),
    })
  )
}
