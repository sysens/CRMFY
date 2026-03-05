/**
 * Telegram contact status (online / last seen) – Redis'da saqlanadi, API'da qaytariladi
 */

import { redis, withRedisOperationTimeout } from '../redis'

const PREFIX = 'telegram:status:'
const TTL_SEC = 3600 // 1 soat

export interface TelegramContactStatus {
  isOnline: boolean
  lastSeen?: number // Unix seconds
}

export function statusKey(workspaceId: string, channelAccountId: string, userId: string): string {
  return `${PREFIX}${workspaceId}:${channelAccountId}:${userId}`
}

export async function saveTelegramUserStatus(
  workspaceId: string,
  channelAccountId: string,
  userId: string,
  data: TelegramContactStatus
): Promise<void> {
  try {
    const key = statusKey(workspaceId, channelAccountId, userId)
    await withRedisOperationTimeout(
      redis.set(key, JSON.stringify({ ...data, updatedAt: Date.now() }), { ex: TTL_SEC }),
      'telegram_status_set'
    )
  } catch {
    // Redis yo'q bo'lsa yoki xato bo'lsa – sessiz
  }
}

export async function getTelegramUserStatus(
  workspaceId: string,
  channelAccountId: string,
  userId: string
): Promise<{ isOnline: boolean; lastSeenAt?: string } | null> {
  try {
    const key = statusKey(workspaceId, channelAccountId, userId)
    const raw = await withRedisOperationTimeout(redis.get<string>(key), 'telegram_status_get', 250)
    if (!raw) return null
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw
    const lastSeen = data.lastSeen as number | undefined
    return {
      isOnline: Boolean(data.isOnline),
      lastSeenAt: lastSeen != null ? new Date(lastSeen * 1000).toISOString() : undefined,
    }
  } catch {
    return null
  }
}
