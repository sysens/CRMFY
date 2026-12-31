/**
 * Telegram contact status (online / last seen) – Redis'da saqlanadi, API'da qaytariladi
 */

import type { ConversationContactStatus, LastSeenPeriod } from '@/lib/types/inbox'
import { redis, withRedisOperationTimeout } from '../redis'
import { telegramChannels } from './config/channels'
import { getReadyPublisher } from './redis/publisher'

const PREFIX = 'telegram:status:'
const DAY_SEC = 24 * 3600
/** Bitta chat holatini Telegram'dan daqiqasiga ko'pi bilan bir marta so'raymiz. */
const REFRESH_INTERVAL_SEC = 60

export interface TelegramContactStatus {
  isOnline: boolean
  lastSeen?: number // Unix seconds
  lastSeenPeriod?: LastSeenPeriod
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
      redis.set(key, JSON.stringify({ ...data, updatedAt: Date.now() }), {
        // Aniq vaqt eskirmaydi, "yaqinda" esa bir kundan keyin noto'g'ri bo'lib qoladi.
        ex: data.lastSeen != null ? 7 * DAY_SEC : DAY_SEC,
      }),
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
): Promise<ConversationContactStatus | null> {
  try {
    const key = statusKey(workspaceId, channelAccountId, userId)
    const raw = await withRedisOperationTimeout(redis.get<string>(key), 'telegram_status_get', 250)
    if (!raw) return null
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw
    const lastSeen = data.lastSeen as number | undefined
    return {
      isOnline: Boolean(data.isOnline),
      lastSeenAt: lastSeen != null ? new Date(lastSeen * 1000).toISOString() : undefined,
      lastSeenPeriod: data.lastSeenPeriod,
    }
  } catch {
    return null
  }
}

/**
 * Hozirgi holatni so'raydi; javob odatdagi `user_status` hodisasi bo'lib keladi. Telegram holat
 * o'zgarishini hamma uchun ham o'zi yubormaydi (masalan, kontaktlarda yo'q mijozlar uchun).
 */
export async function requestTelegramUserStatus(
  workspaceId: string,
  channelAccountId: string,
  userId: string
): Promise<void> {
  try {
    const isFirst = await withRedisOperationTimeout(
      redis.set(`${statusKey(workspaceId, channelAccountId, userId)}:asked`, '1', { ex: REFRESH_INTERVAL_SEC, nx: true }),
      'telegram_status_ask',
      250
    )
    if (!isFirst) return

    const publisher = await getReadyPublisher()
    await publisher.publish(
      telegramChannels.getPeerInfo,
      JSON.stringify({ channelAccountId, workspaceId, userId, requestId: `status-${userId}-${Date.now()}` })
    )
  } catch {
    // Holat yordamchi ma'lumot: xato bo'lsa chat baribir ochiladi
  }
}
