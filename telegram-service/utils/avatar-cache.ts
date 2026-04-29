import { withTelegramPrefix } from './redis'

const DEFAULT_TELEGRAM_AVATAR_CACHE_TTL_SECONDS = 6 * 60 * 60
const TELEGRAM_AVATAR_CACHE_KEY_VERSION = 'v2'

function resolveAvatarCacheTtlSeconds(): number {
  const configuredValue = Number(process.env.TELEGRAM_AVATAR_CACHE_TTL_SECONDS)
  if (Number.isFinite(configuredValue) && configuredValue >= 60) {
    return Math.trunc(configuredValue)
  }

  return DEFAULT_TELEGRAM_AVATAR_CACHE_TTL_SECONDS
}

export const TELEGRAM_AVATAR_CACHE_TTL_SECONDS = resolveAvatarCacheTtlSeconds()

export function buildTelegramAvatarCacheKey(userId: string): string {
  return withTelegramPrefix(`telegram:avatar:${TELEGRAM_AVATAR_CACHE_KEY_VERSION}:${userId}`)
}
