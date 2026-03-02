import { TelegramClient } from 'telegram'

type TelegramClientOptions = NonNullable<ConstructorParameters<typeof TelegramClient>[3]> & {
  useWSS?: boolean
}

const DEFAULT_CONNECTION_RETRIES = 5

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

export function getTelegramClientOptions(): TelegramClientOptions {
  const options: TelegramClientOptions = {
    connectionRetries: parseConnectionRetries(process.env.TELEGRAM_CONNECTION_RETRIES),
  }

  if (isTelegramWssEnabled()) {
    options.useWSS = true
  }

  return options
}
