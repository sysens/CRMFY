import { logger } from "../logger"
import { redis } from "../redis"
import { AUTOMATION_RULE_GUARD_TTL_SECONDS, buildRuleEntityGuardKey } from "./chain"

/**
 * (qoida, entity) juftligi uchun qisqa muddatli rekursiya qulfi.
 *
 * - depth === 0 (foydalanuvchi/tashqi event): qoida har doim ishlaydi va qulf
 *   yangilanadi — keyingi AUTOMATION_RULE_GUARD_TTL_SECONDS ichida shu qoidaning
 *   o'zi keltirib chiqargan zanjir eventlari uni qayta ishga tushira olmaydi.
 * - depth >= 1 (robot natijasida chiqqan event): SET NX — qulf band bo'lsa o'tkazib yuboriladi.
 *
 * Redis ishlamasa "fail-open": chuqurlik limiti baribir zanjirni cheklaydi.
 */
export async function acquireAutomationRuleGuard(input: {
  ruleId: string
  entityId: string
  depth: number
}): Promise<boolean> {
  const key = buildRuleEntityGuardKey(input.ruleId, input.entityId)
  try {
    if (input.depth <= 0) {
      await redis.set(key, "1", { ex: AUTOMATION_RULE_GUARD_TTL_SECONDS })
      return true
    }
    const acquired = await redis.set(key, "1", { ex: AUTOMATION_RULE_GUARD_TTL_SECONDS, nx: true })
    if (!acquired) {
      logger.warn(
        { ruleId: input.ruleId, entityId: input.entityId, depth: input.depth },
        "[automation] rule re-entry blocked by recursion guard"
      )
      return false
    }
    return true
  } catch (error) {
    logger.warn({ err: error, ruleId: input.ruleId }, "[automation] recursion guard unavailable, continuing")
    return true
  }
}

/**
 * Bir martalik (idempotent) bajarilish qulfi — takroriy joblarni bloklash uchun.
 * `whenUnavailable` — Redis ishlamaganda qaytadigan javob.
 */
export async function acquireOnceLock(key: string, ttlSeconds: number, whenUnavailable = true): Promise<boolean> {
  try {
    const acquired = await redis.set(key, "1", { ex: ttlSeconds, nx: true })
    return Boolean(acquired)
  } catch (error) {
    logger.warn({ err: error, key, continued: whenUnavailable }, "[automation] once-lock unavailable")
    return whenUnavailable
  }
}
