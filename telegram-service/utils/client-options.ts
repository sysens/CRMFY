import { TelegramClient } from 'telegram'
import { Logger, LogLevel } from 'telegram/extensions/Logger'

type TelegramClientOptions = NonNullable<ConstructorParameters<typeof TelegramClient>[3]> & {
  useWSS?: boolean
}

const DEFAULT_CONNECTION_RETRIES = 5
const DEFAULT_GRAMJS_LOG_LEVEL = LogLevel.NONE

function parseConnectionRetries(rawValue: string | undefined): number {
  const parsed = Number(rawValue)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_CONNECTION_RETRIES
  }
  return Math.floor(parsed)
}

export function isTelegramWssEnabled(): boolean {
  return process.env.TELEGRAM_USE_WSS === 'true'
}

function parseGramJsLogLevel(rawValue: string | undefined): LogLevel {
  switch (rawValue?.toLowerCase()) {
    case LogLevel.ERROR:
      return LogLevel.ERROR
    case LogLevel.WARN:
      return LogLevel.WARN
    case LogLevel.INFO:
      return LogLevel.INFO
    case LogLevel.DEBUG:
      return LogLevel.DEBUG
    case LogLevel.NONE:
    default:
      return DEFAULT_GRAMJS_LOG_LEVEL
  }
}

export function getTelegramClientOptions(): TelegramClientOptions {
  const options: TelegramClientOptions = {
    connectionRetries: parseConnectionRetries(process.env.TELEGRAM_CONNECTION_RETRIES),
    baseLogger: new Logger(parseGramJsLogLevel(process.env.TELEGRAM_GRAMJS_LOG_LEVEL)),
  }

  if (isTelegramWssEnabled()) {
    options.useWSS = true
  }

  return options
}
