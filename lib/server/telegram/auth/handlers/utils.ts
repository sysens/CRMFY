import { JsonNull, type InputJsonValue } from "@prisma/client/runtime/client"
import { redis } from "@/lib/server/redis"
import { prisma } from "@/lib/server/db"
import { callTelegramAuthService } from "@/lib/server/telegram/auth/client-creator"
import { encryptTelegramSession } from "@/lib/server/telegram/crypto"
import { logger } from "@/lib/server/logger"

export const REDIS_KEY_PREFIX = "tg_client:"
export const REDIS_SESSION_ID_PREFIX = "tg_session_id:"
const JSON_NULL = JsonNull as unknown as InputJsonValue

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

/**
 * The profile when the login has already gone through, else null. A repeated request (second click,
 * browser timeout, another tab) must report that login instead of resetting it.
 */
export async function findFinishedTelegramLogin(channelAccountId: string) {
  const session = await prisma.telegramSession.findUnique({
    where: { channelAccountId },
    select: { status: true, connectedUserId: true, connectedUsername: true, connectedFirstName: true },
  })
  if (session?.status !== "connected") return null

  return {
    id: session.connectedUserId ?? undefined,
    username: session.connectedUsername ?? undefined,
    firstName: session.connectedFirstName ?? undefined,
  }
}

const PENDING_LOGIN_STATUSES = ["pending_code", "pending_2fa"]
/** The Redis keys above and the half-open client in telegram-service are dropped after the same 10 minutes. */
const PENDING_LOGIN_TTL_MS = 10 * 60 * 1000

export function isPendingTelegramLoginStale(updatedAt: Date | null | undefined): boolean {
  return Boolean(updatedAt && Date.now() - updatedAt.getTime() > PENDING_LOGIN_TTL_MS)
}

/** Ends an unfinished login. The status is part of the condition, so a login that just went through stays connected. */
export async function abandonPendingTelegramLogin(channelAccountId: string): Promise<void> {
  const { count } = await prisma.channelAccount.updateMany({
    where: { id: channelAccountId, status: { in: PENDING_LOGIN_STATUSES } },
    data: { status: "disconnected" },
  })
  if (count === 0) return

  await prisma.telegramSession.updateMany({
    where: { channelAccountId, status: { in: PENDING_LOGIN_STATUSES } },
    data: { status: "disconnected" },
  })
  const sessionId = await getRedisValue<string>(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)
  await deleteRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`)
  await deleteRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

  if (sessionId) {
    // Not awaited: telegram-service may be down, and it drops the half-open client later by itself.
    void callTelegramAuthService({ action: "cancel", sessionId }).catch((error: unknown) => {
      logger.warn({ err: error, channelAccountId }, "telegram-service did not close the cancelled login")
    })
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
    code?: string
    /** Seconds until the next attempt can work; the error text already says so in words. */
    waitSeconds?: number
  }
}

/** Telegram dropped the session or telegram-service no longer holds it: only a new code helps. */
export function isTelegramLoginLost(error: TelegramError | undefined): boolean {
  return (
    error?.details?.code === "AUTH_KEY_UNREGISTERED" ||
    Boolean(error?.message?.includes("AUTH_KEY_UNREGISTERED") || error?.message?.includes("SESSION_EXPIRED"))
  )
}
