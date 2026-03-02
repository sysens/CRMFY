import { Prisma } from "@prisma/client"
import { redis } from "@/lib/server/redis"
import { prisma } from "@/lib/server/db"
import { encryptSecret } from "@/lib/server/crypto"
import { encryptTelegramSession } from "@/lib/server/telegram/crypto"

export const REDIS_KEY_PREFIX = "tg_client:"
export const REDIS_SESSION_ID_PREFIX = "tg_session_id:"

export const extractWaitSeconds = (message?: string): number | null => {
  if (!message) return null
  const waitMatch = message.match(/wait of (\d+) seconds/i) || message.match(/FLOOD_WAIT_?(\d+)/i)
  return waitMatch ? Number.parseInt(waitMatch[1], 10) : null
}

/** TTL sekundda; auth holati uchun odatda qisqa (masalan 300–600) beriladi */
export async function setRedisValue(key: string, value: string | Record<string, unknown>, ttlSeconds?: number) {
  const stringValue = typeof value === "string" ? value : JSON.stringify(value)
  if (ttlSeconds) {
    await redis.set(key, stringValue, { ex: ttlSeconds })
  } else {
    await redis.set(key, stringValue)
  }
}

export async function getRedisValue<T>(key: string): Promise<T | null> {
  const value = await redis.get(key)
  if (!value) return null
  try {
    return JSON.parse(value as string) as T
  } catch {
    return value as unknown as T
  }
}

export async function deleteRedisValue(key: string) {
  await redis.del(key)
}

export async function resetTelegramAuthState(channelAccountId: string) {
  await deleteRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`)
  await deleteRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

  await prisma.channelAccount.update({
    where: { id: channelAccountId },
    data: {
      status: "disconnected",
      accessTokenEncrypted: "",
      externalId: null,
      credentials: Prisma.JsonNull,
    },
  })

  await prisma.telegramSession.updateMany({
    where: { channelAccountId },
    data: {
      status: "disconnected",
      sessionString: encryptTelegramSession(""),
      phoneCodeHash: null,
      twoFactorPassword: null,
      connectedUserId: null,
      connectedUsername: null,
      connectedFirstName: null,
    },
  })
}

export interface TelegramError {
  message?: string
  errorMessage?: string
  details?: {
    sessionString?: string
    need2FA?: boolean
  }
}
