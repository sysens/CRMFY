/**
 * `X-CRMFY-Webhook-Id` bo'yicha webhook yetkazib berish idempotentligi.
 * Kalit webform ID bilan scope qilinadi; Redis `SET NX EX 86400`.
 */

import { createHash } from "node:crypto"

import { logger } from "@/lib/server/logger"
import { redis, withRedisOperationTimeout } from "@/lib/server/redis"

export const WEBFORM_WEBHOOK_IDEMPOTENCY_TTL_SECONDS = 86_400

/** "claimed" — birinchi marta; "duplicate" — allaqachon qabul qilingan; "unavailable" — Redis ishlamadi (fail-open). */
export type WebhookDeliveryClaim = "claimed" | "duplicate" | "unavailable"

export function buildWebhookDeliveryKey(webformId: string, deliveryId: string): string {
  const digest = createHash("sha256").update(deliveryId, "utf8").digest("hex")
  return `webform-webhook:delivery:${webformId}:${digest}`
}

export async function claimWebhookDelivery(webformId: string, deliveryId: string): Promise<WebhookDeliveryClaim> {
  const key = buildWebhookDeliveryKey(webformId, deliveryId)
  try {
    const result = await withRedisOperationTimeout(
      redis.set(key, "1", { ex: WEBFORM_WEBHOOK_IDEMPOTENCY_TTL_SECONDS, nx: true }),
      "webform_webhook_idempotency_claim"
    )
    return result === "OK" || result === true ? "claimed" : "duplicate"
  } catch (error) {
    // Imzo/secret tekshiruvi baribir majburiy; Redis uzilishi yetkazib berishni to'xtatmasin.
    logger.warn({ err: error, webformId }, "Webform webhook idempotency check unavailable; processing delivery")
    return "unavailable"
  }
}

/** Ishlov berish muvaffaqiyatsiz bo'lsa kalitni o'chiramiz — provider retry'i qayta ishlanishi uchun. */
export async function releaseWebhookDelivery(webformId: string, deliveryId: string): Promise<void> {
  const key = buildWebhookDeliveryKey(webformId, deliveryId)
  try {
    await withRedisOperationTimeout(redis.del(key), "webform_webhook_idempotency_release")
  } catch (error) {
    logger.warn({ err: error, webformId }, "Webform webhook idempotency key release failed")
  }
}
