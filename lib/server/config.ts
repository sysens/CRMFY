export const CONFIG = {
  SLA_BREACH_HOURS: 1,
  DEFAULT_RATE_LIMIT: 60,
  DEFAULT_RATE_LIMIT_WINDOW: 60,
  SESSION_TTL_DAYS: 1,
  REFRESH_TTL_DAYS: 30,
  MAX_FILE_SIZE_MB: 10,
  MAX_BULK_OPERATIONS: 100,
  PAGINATION_DEFAULT_LIMIT: 20,
  PAGINATION_MAX_LIMIT: 100,
  WEBHOOK_TIMEOUT_MS: 30000,
  QUEUE_MAX_ATTEMPTS: 3,
  QUEUE_PROCESSING_TIMEOUT_MS: 30000,
  SSE_KEEP_ALIVE_MS: 25000,
  REDIS_EVENT_TTL_SECONDS: 60,
  REALTIME_RECENT_EVENTS_TTL: 300,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_RESET_TTL_MINUTES: 60,
} as const

export type ConfigKey = keyof typeof CONFIG
export type ConfigValue<K extends ConfigKey> = typeof CONFIG[K]

export function getConfig<K extends ConfigKey>(key: K): ConfigValue<K> {
  return CONFIG[key]
}

export function getSlaBreachDate(): Date {
  return new Date(Date.now() + CONFIG.SLA_BREACH_HOURS * 60 * 60 * 1000)
}
