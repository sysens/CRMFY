import { objectEnumValues, type InputJsonValue } from "@prisma/client/runtime/library"
import { redis } from "@/lib/server/redis"
import { prisma } from "@/lib/server/db"
import { encryptTelegramSession } from "@/lib/server/telegram/crypto"
import { logger } from "@/lib/server/logger"

export const REDIS_KEY_PREFIX = "tg_client:"
export const REDIS_SESSION_ID_PREFIX = "tg_session_id:"
const JSON_NULL = objectEnumValues.instances.JsonNull as unknown as InputJsonValue

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

export function getPendingAuthSessionId(credentials: unknown): string | null {
  const record = asRecord(credentials)
  const authSessionId = record?.authSessionId
  return typeof authSessionId === "string" && authSessionId.trim().length > 0
    ? authSessionId
    : null
}

export function withPendingAuthSessionId(
  credentials: unknown,
  authSessionId: string
): InputJsonValue {
  const record = asRecord(credentials) ?? {}
  return {
    ...record,
    authSessionId,
  }
}

export const extractWaitSeconds = (message?: string): number | null => {
  if (!message) return null
  const waitMatch = message.match(/wait of (\d+) seconds/i) || message.match(/FLOOD_WAIT_?(\d+)/i)
  return waitMatch ? Number.parseInt(waitMatch[1], 10) : null
}

/** TTL sekundda; auth holati uchun odatda qisqa (masalan 300–600) beriladi */
export async function setRedisValue(key: string, value: string | Record<string, unknown>, ttlSeconds?: number) {
  const stringValue = typeof value === "string" ? value : JSON.stringify(value)
  try {
    if (ttlSeconds) {
      await redis.set(key, stringValue, { ex: ttlSeconds })
    } else {
      await redis.set(key, stringValue)
    }
  } catch (error) {
    logger.warn({ err: error, key }, "Telegram auth Redis set failed, continuing with DB fallback")
  }
}

export async function getRedisValue<T>(key: string): Promise<T | null> {
  let value: unknown
  try {
    value = await redis.get(key)
  } catch (error) {
    logger.warn({ err: error, key }, "Telegram auth Redis get failed, continuing with DB fallback")
    return null
  }
  if (!value) return null
  try {
    return JSON.parse(value as string) as T
  } catch {
    return value as unknown as T
  }
}

export async function deleteRedisValue(key: string) {
  try {
    await redis.del(key)
  } catch (error) {
    logger.warn({ err: error, key }, "Telegram auth Redis delete failed")
  }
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
      credentials: JSON_NULL,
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
