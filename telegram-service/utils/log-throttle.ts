import { logger } from './logger'

const TELEGRAM_TIMEOUT_LOG_INTERVAL_MS = Number(
  process.env.TELEGRAM_TIMEOUT_LOG_INTERVAL_MS || 60_000
)

const lastUpdateTimeoutLogAt = new Map<string, number>()
const transientNetworkCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
])

type NetworkError = Error & {
  code?: string
  address?: string
  port?: number
}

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

export function logTelegramClientUpdateError(channelAccountId: string, error: Error): void {
  if (error.message === 'TIMEOUT') {
    logTelegramUpdateLoopTimeout(channelAccountId)
    return
  }

  const networkError = error as NetworkError
  const isTransientNetworkError = Boolean(
    networkError.code && transientNetworkCodes.has(networkError.code)
  )

  if (!isTransientNetworkError) {
    logger.error(`Telegram client update error for ${channelAccountId}:`, error)
    return
  }

  const now = Date.now()
  const lastLoggedAt = lastUpdateTimeoutLogAt.get(channelAccountId) ?? 0

  if (now - lastLoggedAt < TELEGRAM_TIMEOUT_LOG_INTERVAL_MS) {
    logger.debug(`Telegram transient update error suppressed for ${channelAccountId}: ${networkError.code}`)
    return
  }

  lastUpdateTimeoutLogAt.set(channelAccountId, now)
  logger.warn(
    `Telegram transient update network error for ${channelAccountId}: ${networkError.code ?? error.message}, client will reconnect`
  )
}
