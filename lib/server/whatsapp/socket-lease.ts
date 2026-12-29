import { randomUUID } from "node:crypto"
import { hostname } from "node:os"

import { logger } from "../logger"
import { redis } from "../redis"

/**
 * Bitta WhatsApp akkaunt uchun faqat BITTA jarayon Baileys socket ushlab turishi kerak.
 * Ikkita socket bir xil creds bilan ishlasa, WhatsApp `connectionReplaced` bilan bir-birini
 * uzadi va signal kalitlari (auth state) bir-birini ustidan yozib buziladi.
 *
 * Lease: `SET key token NX PX ttl` semantikasi (Lua orqali atomik), egasi tomonidan
 * davriy yangilanadi, compare-and-delete bilan bo'shatiladi.
 *
 * Token jarayon darajasida (instance) — bir jarayon ichida qayta olish idempotent
 * (reconnect / disconnect+connect oqimlari o'z lease ini "yo'qotmaydi").
 *
 * Redis ishlamasa (timeout / ulanish xatosi) → "unavailable": chaqiruvchi FAIL-OPEN
 * qiladi (socket lease siz ishga tushadi). Sabab: WhatsApp servisi odatda bitta instance
 * (PM2 instances: 1 / bitta docker konteyner), Redis uzilishi butun WhatsApp kanalini
 * o'chirib qo'ymasligi kerak. Redis qaytgach, yangilash skripti kalit yo'q bo'lsa uni
 * qayta egallaydi; boshqa instance egallab olgan bo'lsa — mahalliy socket to'xtatiladi.
 */

export const WHATSAPP_SOCKET_LEASE_TTL_MS = 45_000
export const WHATSAPP_SOCKET_LEASE_RENEW_INTERVAL_MS = 15_000

const LEASE_KEY_PREFIX = "whatsapp:socket-owner:"

const INSTANCE_TOKEN = `${safeHostname()}:${process.pid}:${randomUUID()}`

/** Kalit bo'sh yoki shu instance ga tegishli bo'lsa — egallaydi/yangilaydi (1), aks holda 0. */
const ACQUIRE_OR_RENEW_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if (not current) or current == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
  return 1
end
return 0
`

/** Faqat egasi o'chira oladi (compare-and-delete). */
const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`

export type WhatsAppSocketLeaseResult = "acquired" | "held_by_other" | "unavailable"

function safeHostname(): string {
  try {
    return hostname()
  } catch {
    return "unknown-host"
  }
}

export function getWhatsAppSocketLeaseKey(channelAccountId: string): string {
  return `${LEASE_KEY_PREFIX}${channelAccountId}`
}

export function getWhatsAppSocketLeaseInstanceToken(): string {
  return INSTANCE_TOKEN
}

/**
 * Lease ni oladi yoki (allaqachon shu instance da bo'lsa) muddatini uzaytiradi.
 * Hech qachon throw qilmaydi.
 */
export async function acquireWhatsAppSocketLease(channelAccountId: string): Promise<WhatsAppSocketLeaseResult> {
  try {
    const result = await redis.eval(
      ACQUIRE_OR_RENEW_SCRIPT,
      [getWhatsAppSocketLeaseKey(channelAccountId)],
      [INSTANCE_TOKEN, String(WHATSAPP_SOCKET_LEASE_TTL_MS)]
    )
    return Number(result) === 1 ? "acquired" : "held_by_other"
  } catch (error) {
    logger.warn(
      { err: error, channelAccountId },
      "[whatsapp-lease] redis unavailable while acquiring socket lease"
    )
    return "unavailable"
  }
}

/** Faqat shu instance egasi bo'lsa o'chiradi. Hech qachon throw qilmaydi. */
export async function releaseWhatsAppSocketLease(channelAccountId: string): Promise<void> {
  try {
    await redis.eval(RELEASE_SCRIPT, [getWhatsAppSocketLeaseKey(channelAccountId)], [INSTANCE_TOKEN])
  } catch (error) {
    logger.warn(
      { err: error, channelAccountId },
      "[whatsapp-lease] failed to release socket lease (it will expire on its own)"
    )
  }
}
