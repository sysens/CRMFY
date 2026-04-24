import { logger } from './logger'

const TELEGRAM_TIMEOUT_LOG_INTERVAL_MS = Number(
  process.env.TELEGRAM_TIMEOUT_LOG_INTERVAL_MS || 60_000
)

const lastUpdateTimeoutLogAt = new Map<string, number>()

export function logTelegramUpdateLoopTimeout(channelAccountId: string): void {
  const now = Date.now()
  const lastLoggedAt = lastUpdateTimeoutLogAt.get(channelAccountId) ?? 0

  if (now - lastLoggedAt < TELEGRAM_TIMEOUT_LOG_INTERVAL_MS) {
    logger.debug(`Telegram update loop TIMEOUT (ping) suppressed for ${channelAccountId}`)
    return
  }

  lastUpdateTimeoutLogAt.set(channelAccountId, now)
  logger.warn(`Telegram update loop TIMEOUT (ping) for ${channelAccountId}, client will reconnect`)
}
