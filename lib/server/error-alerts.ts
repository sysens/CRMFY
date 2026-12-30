type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
type JsonObject = { [key: string]: JsonValue | undefined }

type AlertPrimitiveInput = string | number | boolean | bigint | null
type AlertInputValue =
  | AlertPrimitiveInput
  | Error
  | Date
  | AlertInputObject
  | readonly AlertInputValue[]
  | undefined
type AlertInputObject = { [key: string]: AlertInputValue }

export type ErrorAlertLogArg = AlertInputValue

interface TelegramAlertConfig {
  botToken: string
  chatIds: string[]
  minIntervalMs: number
  maxPerMinute: number
  contextLimit: number
}

interface ErrorAlertInput {
  service: string
  env: string
  level: "error" | "fatal"
  message: string
  time: string
  context: JsonObject
}

interface TelegramAlertWritable {
  write(chunk: string | Uint8Array): boolean
}

const DEFAULT_MIN_INTERVAL_MS = 5 * 60 * 1000
const DEFAULT_MAX_PER_MINUTE = 10
const DEFAULT_CONTEXT_LIMIT = 1800
const TELEGRAM_API_BASE = "https://api.telegram.org"
// No \b in front: in https://api.telegram.org/bot<token> the token follows a letter.
const BOT_TOKEN_PATTERN = /(?<!\d)\d{6,12}:[A-Za-z0-9_-]{20,}/g
const BEARER_TOKEN_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi
const JSON_SECRET_PATTERN = /("[^"]*(?:token|secret|password|api[_-]?key)[^"]*"\s*:\s*")[^"]+"/gi
const KEY_VALUE_SECRET_PATTERN = /\b(token|secret|password|api[_-]?key)=([^&\s]+)/gi
const URL_CREDENTIAL_PATTERN = /\b((?:postgresql?|redis|rediss):\/\/[^:\s/@]*:)([^@\s]+)(@)/gi
const SESSION_VALUE_PATTERN = /\b(session(?:Id)?|sid|cookie)=([A-Za-z0-9._~+/=-]{16,})/gi

/** Fields that never leave the server in an alert; covers the redact list of logger.ts at any depth. */
const SENSITIVE_KEY_PATTERN =
  /password|passphrase|secret|token|api_?key|authorization|cookie|credential|session_?(id|string)|^sid$|email$|phone(number)?$|^ip$|ip_?address$|^address$|credit_?card|^ssn$|dateofbirth/i

const lastSentBySignature = new Map<string, number>()
const suppressedBySignature = new Map<string, number>()
const sentTimestamps: number[] = []
const pendingSends = new Set<Promise<void>>()

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback

  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function readAlertConfig(): TelegramAlertConfig | null {
  if (process.env.NODE_ENV === "test") return null

  const enabled = process.env.TELEGRAM_ERROR_ALERT_ENABLED?.trim().toLowerCase()
  if (enabled === "false" || enabled === "0" || enabled === "off") return null
  if (!isExplicitlyEnabled(enabled) && process.env.NODE_ENV !== "production") return null

  const botToken =
    process.env.TELEGRAM_ERROR_ALERT_BOT_TOKEN?.trim() ||
    process.env.ERROR_ALERT_TELEGRAM_BOT_TOKEN?.trim() ||
    ""
  const rawChatIds =
    process.env.TELEGRAM_ERROR_ALERT_CHAT_IDS?.trim() ||
    process.env.ERROR_ALERT_TELEGRAM_CHAT_IDS?.trim() ||
    ""
  const chatIds = rawChatIds
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)

  if (!botToken || chatIds.length === 0) return null

  return {
    botToken,
    chatIds,
    minIntervalMs: readPositiveIntegerEnv("TELEGRAM_ERROR_ALERT_MIN_INTERVAL_MS", DEFAULT_MIN_INTERVAL_MS),
    maxPerMinute: readPositiveIntegerEnv("TELEGRAM_ERROR_ALERT_MAX_PER_MINUTE", DEFAULT_MAX_PER_MINUTE),
    contextLimit: readPositiveIntegerEnv("TELEGRAM_ERROR_ALERT_CONTEXT_LIMIT", DEFAULT_CONTEXT_LIMIT),
  }
}

function isExplicitlyEnabled(value: string | undefined): boolean {
  return value === "true" || value === "1" || value === "on"
}

export function createTelegramErrorAlertStream(): TelegramAlertWritable | null {
  if (!readAlertConfig()) return null

  return {
    write(chunk) {
      const line = typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk)
      notifyTelegramErrorAlertFromLogLine(line)
      return true
    },
  }
}

export function notifyTelegramErrorAlertFromLoggerArgs(
  level: "error" | "fatal",
  args: readonly ErrorAlertLogArg[]
): void {
  const { message, context } = extractAlertFromLoggerArgs(args)
  queueTelegramErrorAlert({
    service: process.env.SERVICE_NAME || "crm-api",
    env: process.env.NODE_ENV || "unknown",
    level,
    message,
    time: new Date().toISOString(),
    context,
  })
}

export function notifyTelegramErrorAlertFromLogLine(line: string): void {
  const trimmed = line.trim()
  if (!trimmed) return

  try {
    const parsed = JSON.parse(trimmed) as JsonValue
    if (!isJsonObject(parsed)) return

    const levelValue = parsed.level
    const level = typeof levelValue === "string" ? levelValue : String(levelValue ?? "")
    if (level !== "error" && level !== "fatal") return

    queueTelegramErrorAlert({
      service: readString(parsed.service, process.env.SERVICE_NAME || "crm-api"),
      env: readString(parsed.env, process.env.NODE_ENV || "unknown"),
      level,
      message: readString(parsed.msg ?? parsed.message, "Server error"),
      time: readTimestamp(parsed.time),
      context: stripPinoBaseFields(parsed),
    })
  } catch {
    queueTelegramErrorAlert({
      service: process.env.SERVICE_NAME || "crm-api",
      env: process.env.NODE_ENV || "unknown",
      level: "error",
      message: "Failed to parse error log line",
      time: new Date().toISOString(),
      context: { line: truncate(sanitizeText(trimmed), 500) },
    })
  }
}

export function notifyProcessErrorAlert(message: string, error: Error): void {
  queueTelegramErrorAlert({
    service: process.env.SERVICE_NAME || "crm-api",
    env: process.env.NODE_ENV || "unknown",
    level: "fatal",
    message,
    time: new Date().toISOString(),
    context: {
      err: serializeError(error),
    },
  })
}

function extractAlertFromLoggerArgs(args: readonly ErrorAlertLogArg[]): {
  message: string
  context: JsonObject
} {
  if (args.length === 0) {
    return { message: "Server error", context: {} }
  }

  const context: JsonObject = {}
  const extra: JsonValue[] = []
  let message = "Server error"
  let messageIndex = -1

  const firstArg = args[0]
  const secondArg = args[1]

  if (typeof firstArg === "string" && firstArg.trim().length > 0) {
    message = sanitizeText(firstArg)
    messageIndex = 0
  } else if (firstArg instanceof Error) {
    message = sanitizeText(firstArg.message || message)
    context.err = serializeError(firstArg)
    if (typeof secondArg === "string" && secondArg.trim().length > 0) {
      message = sanitizeText(secondArg)
      messageIndex = 1
    }
  } else if (isAlertInputObject(firstArg)) {
    mergeContext(context, sanitizeAlertObject(firstArg))
    if (typeof secondArg === "string" && secondArg.trim().length > 0) {
      message = sanitizeText(secondArg)
      messageIndex = 1
    }
  }

  args.forEach((arg, index) => {
    if (index === messageIndex) return
    if (index === 0 && (arg instanceof Error || isAlertInputObject(arg))) return

    if (arg instanceof Error) {
      if (!context.err) {
        context.err = serializeError(arg)
      } else {
        extra.push(serializeError(arg))
      }
      return
    }

    if (isAlertInputObject(arg)) {
      extra.push(sanitizeAlertObject(arg))
      return
    }

    const sanitized = sanitizeAlertValue(arg)
    if (sanitized !== undefined) {
      extra.push(sanitized)
    }
  })

  if (extra.length > 0) {
    context.extra = extra
  }

  return { message, context }
}

function queueTelegramErrorAlert(input: ErrorAlertInput): void {
  // Bot sozlanmagan bo'lsa alert yuborilmaydi. Bu loglashni to'xtatmaydi:
  // asosiy log (stdout) logger.ts da alertdan mustaqil yoziladi.
  const config = readAlertConfig()
  if (!config) return
  const signature = buildSignature(input)
  if (!shouldSend(signature, config)) return

  const suppressedCount = suppressedBySignature.get(signature) ?? 0
  suppressedBySignature.delete(signature)

  const text = formatTelegramMessage(input, config.contextLimit, suppressedCount)
  for (const chatId of config.chatIds) {
    trackPendingSend(sendTelegramMessage(config.botToken, chatId, text))
  }
}

function trackPendingSend(send: Promise<void>): void {
  pendingSends.add(send)
  void send.finally(() => {
    pendingSends.delete(send)
  })
}

/**
 * Navbatdagi (in-flight) Telegram alertlar yuborilishini kutadi, lekin
 * `timeoutMs` dan oshmaydi. Fatal xatodan keyin process.exit() dan oldin
 * chaqiriladi, shunda alert yo'qolib qolmaydi.
 */
export async function flushErrorAlerts(timeoutMs = 3_000): Promise<void> {
  if (pendingSends.size === 0) return

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, Math.max(0, timeoutMs))
    if (typeof timer === "object" && timer !== null) {
      const handle = timer as { unref?: () => void }
      handle.unref?.()
    }
  })

  try {
    await Promise.race([Promise.allSettled([...pendingSends]).then(() => undefined), timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function shouldSend(signature: string, config: TelegramAlertConfig): boolean {
  const now = Date.now()
  const lastSentAt = lastSentBySignature.get(signature) ?? 0
  if (now - lastSentAt < config.minIntervalMs) {
    suppressedBySignature.set(signature, (suppressedBySignature.get(signature) ?? 0) + 1)
    return false
  }

  while (sentTimestamps.length > 0 && now - (sentTimestamps[0] ?? 0) > 60_000) {
    sentTimestamps.shift()
  }
  if (sentTimestamps.length >= config.maxPerMinute) {
    suppressedBySignature.set(signature, (suppressedBySignature.get(signature) ?? 0) + 1)
    return false
  }

  lastSentBySignature.set(signature, now)
  sentTimestamps.push(now)
  return true
}

function buildSignature(input: ErrorAlertInput): string {
  const err = input.context.err
  const errMessage = isJsonObject(err) ? readString(err.message, "") : ""
  const path = readString(input.context.path, "")
  return `${input.service}:${input.level}:${input.message}:${errMessage}:${path}`
}

function formatTelegramMessage(input: ErrorAlertInput, contextLimit: number, suppressedCount: number): string {
  const context = truncate(sanitizeText(JSON.stringify(input.context, null, 2)), contextLimit)
  const lines = [
    "[CRMFY ERROR]",
    `Vaqt: ${input.time}`,
    `Env: ${input.env}`,
    `Service: ${input.service}`,
    `Level: ${input.level}`,
    `Sabab: ${sanitizeText(input.message)}`,
  ]

  if (suppressedCount > 0) {
    lines.push(`Takrorlangan xabarlar: ${suppressedCount} ta dedupe qilindi`)
  }

  lines.push("", "Log:", context)
  return lines.join("\n")
}

async function sendTelegramMessage(botToken: string, chatId: string, text: string): Promise<void> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 6_000)

  try {
    await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: truncate(text, 3900),
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    })
  } catch {
    // Alert transport must never crash the app or recurse into logger.error.
  } finally {
    clearTimeout(timeout)
  }
}

function stripPinoBaseFields(record: JsonObject): JsonObject {
  const context: JsonObject = {}
  for (const [key, value] of Object.entries(record)) {
    if (key === "level" || key === "time" || key === "env" || key === "service" || key === "msg") {
      continue
    }
    context[key] = sanitizeAlertField(key, value)
  }
  return context
}

function sanitizeAlertObject(value: AlertInputObject): JsonObject {
  return sanitizeAlertValue(value) as JsonObject
}

function sanitizeAlertField(key: string, value: AlertInputValue, seen?: WeakSet<object>): JsonValue | undefined {
  // An empty value stays visible: it explains many failures and gives nothing away.
  if (value !== null && value !== undefined && value !== "" && SENSITIVE_KEY_PATTERN.test(key)) return "[REDACTED]"
  return sanitizeAlertValue(value, seen)
}

function sanitizeAlertValue(
  value: AlertInputValue,
  seen: WeakSet<object> = new WeakSet<object>()
): JsonValue | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === "string") return sanitizeText(value)
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value)
  if (typeof value === "boolean") return value
  if (typeof value === "bigint") return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Error) return serializeError(value, seen)

  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeAlertValue(item, seen))
      .filter((item): item is JsonValue => item !== undefined)
  }

  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]"
    }

    seen.add(value)
    const output: JsonObject = {}
    for (const [key, childValue] of Object.entries(value)) {
      output[key] = sanitizeAlertField(key, childValue, seen)
    }
    seen.delete(value)
    return output
  }

  return sanitizeText(String(value))
}

function serializeError(error: Error, seen: WeakSet<object> = new WeakSet<object>()): JsonObject {
  const base: JsonObject = {
    name: sanitizeText(error.name),
    message: sanitizeText(error.message),
    stack: sanitizeText(error.stack ?? ""),
  }

  const enriched = error as Error & AlertInputObject
  for (const [key, value] of Object.entries(enriched)) {
    if (key === "name" || key === "message" || key === "stack") continue
    base[key] = sanitizeAlertField(key, value, seen)
  }

  return base
}

function mergeContext(target: JsonObject, source: JsonObject): void {
  for (const [key, value] of Object.entries(source)) {
    target[key] = value
  }
}

export function sanitizeText(value: string): string {
  return value
    .replace(BOT_TOKEN_PATTERN, "[REDACTED_BOT_TOKEN]")
    .replace(BEARER_TOKEN_PATTERN, "$1[REDACTED]")
    .replace(KEY_VALUE_SECRET_PATTERN, "$1=[REDACTED]")
    .replace(JSON_SECRET_PATTERN, '$1[REDACTED]"')
    .replace(URL_CREDENTIAL_PATTERN, "$1[REDACTED]$3")
    .replace(SESSION_VALUE_PATTERN, "$1=[REDACTED_SESSION]")
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  return `${value.slice(0, maxLength)}\n...truncated`
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isAlertInputObject(value: AlertInputValue): value is AlertInputObject {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Error) && !(value instanceof Date)
}

function readString(value: JsonValue | undefined, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback
}

function readTimestamp(value: JsonValue | undefined): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString()
  }
  if (typeof value === "string" && value.trim()) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
  }
  return new Date().toISOString()
}
