import crypto from "crypto"
import { resetRateLimit, resolveRateLimitOnError } from "@/lib/server/rate-limit"

const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_ACCOUNT_KEY_PREFIX = "ratelimit:login:account"

// Login brute-force himoyasi faqat muvaffaqiyatsiz urinishlarni sanaydi (15 daqiqalik oyna).
export function getLoginAccountLimiterConfig() {
  return {
    windowMs: LOGIN_WINDOW_MS,
    maxRequests: 10,
    keyPrefix: LOGIN_ACCOUNT_KEY_PREFIX,
    onError: resolveRateLimitOnError("memory-fallback"),
  }
}

// IP limiti account limitidan yuqori: butun ofis bitta tashqi IP orqali kiradi.
export function getLoginIpLimiterConfig() {
  return {
    windowMs: LOGIN_WINDOW_MS,
    maxRequests: 30,
    keyPrefix: "ratelimit:login:ip",
    onError: resolveRateLimitOnError("memory-fallback"),
  }
}

export function getLoginAccountRateLimitId(email: string): string {
  return crypto.createHash("sha256").update(`login-account:${email.toLowerCase()}`).digest("hex")
}

export async function resetLoginAccountLimit(email: string): Promise<void> {
  await resetRateLimit(getLoginAccountRateLimitId(email), LOGIN_ACCOUNT_KEY_PREFIX)
}
