import { inspect } from 'node:util'

export type AlertArg = string | number | boolean | null | Error | object

interface TelegramAlertConfig {
  botToken: string
  chatIds: string[]
  minIntervalMs: number
  maxPerMinute: number
}

const DEFAULT_MIN_INTERVAL_MS = 5 * 60 * 1000
const DEFAULT_MAX_PER_MINUTE = 10
const TELEGRAM_API_BASE = 'https://api.telegram.org'
// No \b in front: in https://api.telegram.org/bot<token> the token follows a letter.
const BOT_TOKEN_PATTERN = /(?<!\d)\d{6,12}:[A-Za-z0-9_-]{20,}/g
const BEARER_TOKEN_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi
const KEY_VALUE_SECRET_PATTERN = /\b(token|secret|password|api[_-]?key)=([^&\s]+)/gi
const JSON_SECRET_PATTERN = /("[^"]*(?:token|secret|password|api[_-]?key)[^"]*"\s*:\s*")[^"]+"/gi
const URL_PASSWORD_PATTERN = /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]*:)[^\s'"]+@/gi
// This package is built alone, so the field names of lib/server/error-alerts.ts are repeated here.
const SECRET_FIELD_PATTERN =
  /password|passphrase|secret|token|api_?(key|hash)|authorization|cookie|credential|session_?(id|string)|phone_?code|^sid$|email$|phone(number)?$|^ip$|ip_?address$|^address$|credit_?card|^ssn$|dateofbirth/i
const INSPECT_DEPTH = 5

const lastSentBySignature = new Map<string, number>()
const sentTimestamps: number[] = []
const pendingAlerts = new Set<Promise<void>>()
const SERVICE_ENV_KEYS = [
  'DOKPLOY_SERVICE_NAME',
  'DOKPLOY_APP_NAME',
  'DOKPLOY_PROJECT_NAME',
  'SERVICE_NAME',
  'APP_NAME',
  'HOSTNAME',
] as const
const HOST_ENV_KEYS = ['APP_URL', 'NEXT_PUBLIC_APP_URL', 'PUBLIC_APP_URL', 'HOSTNAME'] as const

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback

  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function readAlertConfig(): TelegramAlertConfig | null {
  if (process.env.NODE_ENV === 'test') return null

  const enabled = process.env.TELEGRAM_ERROR_ALERT_ENABLED?.trim().toLowerCase()
  if (enabled === 'false' || enabled === '0' || enabled === 'off') return null
  if (!isExplicitlyEnabled(enabled) && process.env.NODE_ENV !== 'production') return null

  const botToken =
    process.env.TELEGRAM_ERROR_ALERT_BOT_TOKEN?.trim() ||
    process.env.ERROR_ALERT_TELEGRAM_BOT_TOKEN?.trim() ||
    ''
  const rawChatIds =
    process.env.TELEGRAM_ERROR_ALERT_CHAT_IDS?.trim() ||
    process.env.ERROR_ALERT_TELEGRAM_CHAT_IDS?.trim() ||
    ''
  const chatIds = rawChatIds
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)

  if (!botToken || chatIds.length === 0) return null

  return {
    botToken,
    chatIds,
    minIntervalMs: readPositiveIntegerEnv('TELEGRAM_ERROR_ALERT_MIN_INTERVAL_MS', DEFAULT_MIN_INTERVAL_MS),
    maxPerMinute: readPositiveIntegerEnv('TELEGRAM_ERROR_ALERT_MAX_PER_MINUTE', DEFAULT_MAX_PER_MINUTE),
  }
}

function isExplicitlyEnabled(value: string | undefined): boolean {
  return value === 'true' || value === '1' || value === 'on'
}

export function notifyTelegramServiceErrorAlert(message: string, args: readonly AlertArg[]): void {
  const config = readAlertConfig()
  if (!config) return
  if (!shouldSend(message, config)) return

  const text = formatTelegramMessage(message, args)
  for (const chatId of config.chatIds) {
    const alert = sendTelegramMessage(config.botToken, chatId, text)
    pendingAlerts.add(alert)
    void alert.finally(() => pendingAlerts.delete(alert))
  }
}

/** Waits for the alerts that are still being sent; for use right before process.exit(). */
export async function flushErrorAlerts(timeoutMs = 3_000): Promise<void> {
  await Promise.race([
    Promise.allSettled(pendingAlerts),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ])
}

function shouldSend(message: string, config: TelegramAlertConfig): boolean {
  const now = Date.now()
  const signature = message
  const lastSentAt = lastSentBySignature.get(signature) ?? 0
  if (now - lastSentAt < config.minIntervalMs) return false

  while (sentTimestamps.length > 0 && now - (sentTimestamps[0] ?? 0) > 60_000) {
    sentTimestamps.shift()
  }
  if (sentTimestamps.length >= config.maxPerMinute) return false

  lastSentBySignature.set(signature, now)
  sentTimestamps.push(now)
  return true
}

function formatTelegramMessage(message: string, args: readonly AlertArg[]): string {
  const serviceName = readFirstEnv(SERVICE_ENV_KEYS) || 'crm-telegram'
  const hostHint = readFirstEnv(HOST_ENV_KEYS) || 'unknown-host'
  const context = args.map(describeArg).join(' ')
  return truncate(
    [
      '[CRMFY ERROR]',
      `Vaqt: ${new Date().toISOString()}`,
      `Env: ${process.env.NODE_ENV || 'unknown'}`,
      `Service: ${serviceName}`,
      `Manba: ${isLocalRuntime(hostHint) ? 'localhost' : 'server'} (${hostHint})`,
      'Level: error',
      `Sabab: ${sanitizeText(message)}`,
      '',
      'Log:',
      context || '-',
    ].join('\n'),
    3900
  )
}

function readFirstEnv(keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = process.env[key]?.trim()
    if (value) return value
  }
  return null
}

function isLocalRuntime(value: string): boolean {
  const normalizedValue = value.toLowerCase()
  return (
    process.env.NODE_ENV === 'development' ||
    normalizedValue.includes('localhost') ||
    normalizedValue.includes('127.0.0.1') ||
    normalizedValue.includes('::1')
  )
}

async function sendTelegramMessage(botToken: string, chatId: string, text: string): Promise<void> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 6_000)

  try {
    await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    })
  } catch {
    // Error alerting must not crash telegram-service or recurse into logging.
  } finally {
    clearTimeout(timeout)
  }
}

function describeArg(value: unknown): string {
  try {
    return sanitizeText(inspect(maskSecretFields(value), { depth: INSPECT_DEPTH, colors: false, breakLength: Infinity }))
  } catch {
    // Some objects cannot be copied; an alert must never break the code that logs the error.
    return '[unprintable]'
  }
}

/** A copy for inspect(); it keeps the prototype, so an error is still printed as an error. */
function maskSecretFields(value: unknown, depth = 0): unknown {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value) || depth > INSPECT_DEPTH) return value
  if (Array.isArray(value)) return value.map((item) => maskSecretFields(item, depth + 1))
  // Dates, promises and the like keep their content outside of fields, so a copy would lose it.
  if (!(value instanceof Error) && Object.keys(value).length === 0) return value

  const fields = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>
  // V8 keeps the stack behind a getter that works only on the original error.
  if (value instanceof Error) fields.stack = { value: value.stack }
  for (const [name, field] of Object.entries(fields)) {
    if (!('value' in field)) continue
    // An empty value stays visible: it explains many failures and gives nothing away.
    field.value = field.value && SECRET_FIELD_PATTERN.test(name) ? '[REDACTED]' : maskSecretFields(field.value, depth + 1)
  }
  return Object.create(Object.getPrototypeOf(value), fields)
}

function sanitizeText(value: string): string {
  return value
    .replace(BOT_TOKEN_PATTERN, '[REDACTED_BOT_TOKEN]')
    .replace(BEARER_TOKEN_PATTERN, '$1[REDACTED]')
    .replace(KEY_VALUE_SECRET_PATTERN, '$1=[REDACTED]')
    .replace(JSON_SECRET_PATTERN, '$1[REDACTED]"')
    .replace(URL_PASSWORD_PATTERN, '$1[REDACTED]@')
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  return `${value.slice(0, maxLength)}\n...truncated`
}
