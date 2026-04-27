import { Writable } from "node:stream"

type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
type JsonObject = { [key: string]: JsonValue | undefined }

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
  level: string
  message: string
  time: string
  context: JsonObject
}

const DEFAULT_MIN_INTERVAL_MS = 5 * 60 * 1000
const DEFAULT_MAX_PER_MINUTE = 10
const DEFAULT_CONTEXT_LIMIT = 1800
const TELEGRAM_API_BASE = "https://api.telegram.org"
const SENSITIVE_TEXT_PATTERNS = [
  /\b\d{6,12}:[A-Za-z0-9_-]{20,}\b/g,
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi,
  /\b(token|secret|password|api[_-]?key)=([^&\s]+)/gi,
]

const lastSentBySignature = new Map<string, number>()
const sentTimestamps: number[] = []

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

export function createTelegramErrorAlertStream(): Writable | null {
  if (!readAlertConfig()) return null

  return new Writable({
    write(chunk, _encoding, callback) {
      notifyTelegramErrorAlertFromLogLine(chunk.toString("utf8"))
      callback()
    },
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
      err: {
        name: error.name,
        message: sanitizeText(error.message),
        stack: sanitizeText(error.stack ?? ""),
      },
    },
  })
}

function queueTelegramErrorAlert(input: ErrorAlertInput): void {
  const config = readAlertConfig()
  if (!config) return
  if (!shouldSend(input, config)) return

  const text = formatTelegramMessage(input, config.contextLimit)
  for (const chatId of config.chatIds) {
    void sendTelegramMessage(config.botToken, chatId, text)
  }
}

function shouldSend(input: ErrorAlertInput, config: TelegramAlertConfig): boolean {
  const now = Date.now()
  const signature = buildSignature(input)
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

function buildSignature(input: ErrorAlertInput): string {
  const err = input.context.err
  const errMessage = isJsonObject(err) ? readString(err.message, "") : ""
  const path = readString(input.context.path, "")
  return `${input.service}:${input.level}:${input.message}:${errMessage}:${path}`
}

function formatTelegramMessage(input: ErrorAlertInput, contextLimit: number): string {
  const context = truncate(sanitizeText(JSON.stringify(input.context, null, 2)), contextLimit)
  return [
    "[CRMFY ERROR]",
    `Vaqt: ${input.time}`,
    `Env: ${input.env}`,
    `Service: ${input.service}`,
    `Level: ${input.level}`,
    `Sabab: ${sanitizeText(input.message)}`,
    "",
    "Log:",
    context,
  ].join("\n")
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
    context[key] = sanitizeJsonValue(value)
  }
  return context
}

function sanitizeJsonValue(value: JsonValue | undefined): JsonValue | undefined {
  if (typeof value === "string") return sanitizeText(value)
  if (Array.isArray(value)) return value.map((item) => sanitizeJsonValue(item) ?? null)
  if (isJsonObject(value)) {
    const output: JsonObject = {}
    for (const [key, childValue] of Object.entries(value)) {
      output[key] = sanitizeJsonValue(childValue)
    }
    return output
  }
  return value
}

function sanitizeText(value: string): string {
  return SENSITIVE_TEXT_PATTERNS.reduce((text, pattern) => text.replace(pattern, "$1[REDACTED]"), value)
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  return `${value.slice(0, maxLength)}\n...truncated`
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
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
