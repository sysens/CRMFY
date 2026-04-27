interface TelegramMonitoringBotConfig {
  botToken: string
  authorizedChatIds: string[]
  pollTimeoutSeconds: number
}

const DEFAULT_POLL_TIMEOUT_SECONDS = 45

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const rawValue = process.env[name]?.trim()
  if (!rawValue) return fallback

  const parsedValue = Number.parseInt(rawValue, 10)
  return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : fallback
}

function parseChatIds(value: string | undefined): string[] {
  if (!value) return []

  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export function readTelegramMonitoringBotConfig(): TelegramMonitoringBotConfig | null {
  if (process.env.NODE_ENV === "test") return null

  const enabled = process.env.TELEGRAM_MONITORING_BOT_ENABLED?.trim().toLowerCase()
  if (enabled === "false" || enabled === "0" || enabled === "off") {
    return null
  }

  const botToken =
    process.env.TELEGRAM_MONITORING_BOT_TOKEN?.trim() ||
    process.env.TELEGRAM_ERROR_ALERT_BOT_TOKEN?.trim() ||
    process.env.ERROR_ALERT_TELEGRAM_BOT_TOKEN?.trim() ||
    ""

  const authorizedChatIds = parseChatIds(
    process.env.TELEGRAM_MONITORING_BOT_CHAT_IDS?.trim() ||
      process.env.TELEGRAM_ERROR_ALERT_CHAT_IDS?.trim() ||
      process.env.ERROR_ALERT_TELEGRAM_CHAT_IDS?.trim()
  )

  if (!botToken || authorizedChatIds.length === 0) {
    return null
  }

  return {
    botToken,
    authorizedChatIds,
    pollTimeoutSeconds: readPositiveIntegerEnv(
      "TELEGRAM_MONITORING_BOT_POLL_TIMEOUT_SECONDS",
      DEFAULT_POLL_TIMEOUT_SECONDS
    ),
  }
}

export function isTelegramMonitoringChatAuthorized(chatId: string, config: TelegramMonitoringBotConfig): boolean {
  return config.authorizedChatIds.includes(chatId)
}

export type { TelegramMonitoringBotConfig }
