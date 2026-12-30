import { createHmac } from "node:crypto"
import { performance } from "node:perf_hooks"

type Provider =
  | "telegram"
  | "telegram-web"
  | "whatsapp"
  | "whatsapp-web"
  | "instagram"
  | "facebook"
  | "tiktok"
  | "generic"
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }
type HttpMethod = "POST"

type LoadConfig = {
  provider: Provider
  url: string
  total: number
  concurrency: number
  ratePerSecond: number
  timeoutMs: number
  uniqueUsers: number
  chatStart: number
  updateStart: number
  messageStart: number
  allowProduction: boolean
  metaAppSecret: string | null
  loadTestSecret: string | null
  channelAccountId: string | null
  payloadTemplate: JsonValue | null
  method: HttpMethod
}

type RequestResult = {
  ok: boolean
  status: number
  latencyMs: number
  error: string | null
}

const DEFAULT_TIMEOUT_MS = 10_000

function printHelp(): never {
  console.log(`
CRMFY webhook load-test

Usage:
  bun run load:webhook -- --provider=telegram --url="https://staging.example.com/api/public/telegram/webhook/SECRET" --total=10000 --unique-users=10000 --concurrency=100 --rate=300

Required:
  --url                 Full webhook URL

Options:
  --provider            telegram | telegram-web | whatsapp | whatsapp-web | instagram | facebook | tiktok | generic (default: telegram)
  --total               Total requests (default: 1000)
  --concurrency         Concurrent in-flight requests (default: 25)
  --rate                Max request starts per second, 0 = unlimited (default: 0)
  --timeout-ms          Per-request timeout (default: ${DEFAULT_TIMEOUT_MS})
  --unique-users        Number of rotating unique sender IDs (default: total)
  --chat-start          First generated chat/user ID (default: 9000000000)
  --update-start        First Telegram update_id (default: current timestamp seconds)
  --message-start       First message ID (default: 1)
  --payload-file        JSON payload template, used as-is except generic index fields
  --meta-app-secret     Adds X-Hub-Signature-256 for Meta/WhatsApp webhooks
  --load-test-secret    Sends X-Load-Test-Secret for CRMFY test-only endpoints
  --channel-account-id  Required for telegram-web and whatsapp-web test endpoints; for tiktok pass the account's business open_id
  --allow-production    Required when URL host is crmfy.uz

Safe ramp example:
  bun run load:webhook -- --provider=telegram --url="https://staging.crmfy.uz/api/public/telegram/webhook/SECRET" --total=1000 --concurrency=25 --rate=50
  bun run load:webhook -- --provider=telegram --url="https://staging.crmfy.uz/api/public/telegram/webhook/SECRET" --total=10000 --concurrency=100 --rate=200
  bun run load:webhook -- --provider=telegram --url="https://staging.crmfy.uz/api/public/telegram/webhook/SECRET" --total=100000 --concurrency=250 --rate=500
`.trim())
  process.exit(0)
}

function readArgValue(args: string[], index: number): string {
  const current = args[index] ?? ""
  const equalIndex = current.indexOf("=")
  if (equalIndex >= 0) return current.slice(equalIndex + 1)
  const next = args[index + 1]
  if (!next || next.startsWith("--")) {
    throw new Error(`Missing value for ${current}`)
  }
  return next
}

function parseNumber(name: string, value: string, minimum: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < minimum) {
    throw new Error(`${name} must be a number >= ${minimum}`)
  }
  return Math.floor(parsed)
}

function parseProvider(value: string): Provider {
  if (
    value === "telegram" ||
    value === "telegram-web" ||
    value === "whatsapp" ||
    value === "whatsapp-web" ||
    value === "instagram" ||
    value === "facebook" ||
    value === "tiktok" ||
    value === "generic"
  ) {
    return value
  }
  throw new Error(`Unsupported provider: ${value}`)
}

async function readPayloadTemplate(filePath: string): Promise<JsonValue> {
  const file = Bun.file(filePath)
  const text = await file.text()
  return JSON.parse(text) as JsonValue
}

async function parseArgs(argv: string[]): Promise<LoadConfig> {
  if (argv.includes("--help") || argv.includes("-h")) printHelp()

  let provider: Provider = "telegram"
  let url = ""
  let total = 1000
  let concurrency = 25
  let ratePerSecond = 0
  let timeoutMs = DEFAULT_TIMEOUT_MS
  let uniqueUsers = 0
  let chatStart = 9_000_000_000
  let updateStart = Math.floor(Date.now() / 1000)
  let messageStart = 1
  let allowProduction = false
  let metaAppSecret: string | null = null
  let loadTestSecret: string | null = null
  let channelAccountId: string | null = null
  let payloadTemplate: JsonValue | null = null

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? ""
    if (!arg.startsWith("--")) continue

    if (arg === "--allow-production") {
      allowProduction = true
      continue
    }

    const value = readArgValue(argv, index)
    if (!arg.includes("=")) index += 1

    const key = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg
    if (key === "--provider") provider = parseProvider(value)
    else if (key === "--url") url = value
    else if (key === "--total") total = parseNumber(key, value, 1)
    else if (key === "--concurrency") concurrency = parseNumber(key, value, 1)
    else if (key === "--rate") ratePerSecond = parseNumber(key, value, 0)
    else if (key === "--timeout-ms") timeoutMs = parseNumber(key, value, 1000)
    else if (key === "--unique-users") uniqueUsers = parseNumber(key, value, 1)
    else if (key === "--chat-start") chatStart = parseNumber(key, value, 1)
    else if (key === "--update-start") updateStart = parseNumber(key, value, 1)
    else if (key === "--message-start") messageStart = parseNumber(key, value, 1)
    else if (key === "--meta-app-secret") metaAppSecret = value
    else if (key === "--load-test-secret") loadTestSecret = value
    else if (key === "--channel-account-id") channelAccountId = value
    else if (key === "--payload-file") payloadTemplate = await readPayloadTemplate(value)
    else throw new Error(`Unknown option: ${key}`)
  }

  if (!url) throw new Error("--url is required")
  if ((provider === "telegram-web" || provider === "whatsapp-web" || provider === "tiktok") && !channelAccountId) {
    throw new Error(`--channel-account-id is required for --provider=${provider}`)
  }
  if ((provider === "telegram-web" || provider === "whatsapp-web") && !loadTestSecret) {
    throw new Error(`--load-test-secret is required for --provider=${provider}`)
  }

  const host = new URL(url).hostname.toLowerCase()
  if (!allowProduction && (host === "crmfy.uz" || host.endsWith(".crmfy.uz"))) {
    throw new Error("Production URL detected. Add --allow-production only after staging ramp tests pass.")
  }

  return {
    provider,
    url,
    total,
    concurrency: Math.min(concurrency, total),
    ratePerSecond,
    timeoutMs,
    uniqueUsers: uniqueUsers || total,
    chatStart,
    updateStart,
    messageStart,
    allowProduction,
    metaAppSecret,
    loadTestSecret,
    channelAccountId,
    payloadTemplate,
    method: "POST",
  }
}

function currentUnixSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

function userIdFor(config: LoadConfig, index: number): number {
  return config.chatStart + (index % config.uniqueUsers)
}

function telegramPayload(config: LoadConfig, index: number): JsonValue {
  const chatId = userIdFor(config, index)
  return {
    update_id: config.updateStart + index,
    message: {
      message_id: config.messageStart + index,
      date: currentUnixSeconds(),
      chat: {
        id: chatId,
        type: "private",
        first_name: `Load ${chatId}`,
        username: `load_${chatId}`,
      },
      from: {
        id: chatId,
        is_bot: false,
        first_name: `Load ${chatId}`,
        username: `load_${chatId}`,
      },
      text: `CRMFY load-test message ${index + 1}`,
    },
  }
}

function telegramWebPayload(config: LoadConfig, index: number): JsonValue {
  const chatId = userIdFor(config, index)
  return {
    channelAccountId: config.channelAccountId,
    chatId,
    firstName: `Load ${chatId}`,
    username: `load_${chatId}`,
    text: `CRMFY Telegram load-test message ${index + 1}`,
    messageId: config.messageStart + index,
    messageAt: new Date().toISOString(),
  }
}

function whatsappPayload(config: LoadConfig, index: number): JsonValue {
  const sender = String(userIdFor(config, index))
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "load-test-waba",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: "10000000000",
                phone_number_id: "load-test-phone-number-id",
              },
              contacts: [
                {
                  wa_id: sender,
                  profile: { name: `Load ${sender}` },
                },
              ],
              messages: [
                {
                  id: `wamid.load.${config.messageStart + index}`,
                  from: sender,
                  timestamp: String(currentUnixSeconds()),
                  type: "text",
                  text: { body: `CRMFY WhatsApp load-test ${index + 1}` },
                },
              ],
            },
          },
        ],
      },
    ],
  }
}

function whatsappWebPayload(config: LoadConfig, index: number): JsonValue {
  const sender = String(userIdFor(config, index))
  return {
    channelAccountId: config.channelAccountId,
    senderJid: `${sender}@s.whatsapp.net`,
    senderName: `Load ${sender}`,
    text: `CRMFY WhatsApp Web load-test ${index + 1}`,
    externalMessageId: `wa-web-load-${config.messageStart + index}`,
    messageAt: new Date().toISOString(),
  }
}

function metaMessagingPayload(config: LoadConfig, index: number, objectName: "instagram" | "page"): JsonValue {
  const sender = String(userIdFor(config, index))
  return {
    object: objectName,
    entry: [
      {
        id: "load-test-page",
        time: Date.now(),
        messaging: [
          {
            sender: { id: sender },
            recipient: { id: "load-test-business" },
            timestamp: Date.now(),
            message: {
              mid: `mid.load.${config.messageStart + index}`,
              text: `CRMFY ${objectName} load-test ${index + 1}`,
            },
          },
        ],
      },
    ],
  }
}

function tiktokPayload(config: LoadConfig, index: number): JsonValue {
  const sender = String(userIdFor(config, index))
  return {
    client_key: "load-test",
    event: "im_receive_msg",
    create_time: currentUnixSeconds(),
    user_openid: config.channelAccountId,
    content: JSON.stringify({
      from: `Load ${sender}`,
      from_user: { id: sender, role: "personal_account" },
      to_user: { id: config.channelAccountId, role: "business_account" },
      conversation_id: `ttconv-${sender}`,
      message_id: `ttmsg-${config.messageStart + index}`,
      timestamp: Date.now(),
      type: "text",
      text: { body: `CRMFY TikTok load-test ${index + 1}` },
    }),
  }
}

function genericPayload(config: LoadConfig, index: number): JsonValue {
  if (config.payloadTemplate) return config.payloadTemplate
  return {
    id: `generic-load-${config.messageStart + index}`,
    index,
    userId: String(userIdFor(config, index)),
    text: `CRMFY generic load-test ${index + 1}`,
    timestamp: new Date().toISOString(),
  }
}

function buildPayload(config: LoadConfig, index: number): JsonValue {
  if (config.payloadTemplate && config.provider !== "generic") return config.payloadTemplate
  if (config.provider === "telegram") return telegramPayload(config, index)
  if (config.provider === "telegram-web") return telegramWebPayload(config, index)
  if (config.provider === "whatsapp") return whatsappPayload(config, index)
  if (config.provider === "whatsapp-web") return whatsappWebPayload(config, index)
  if (config.provider === "instagram") return metaMessagingPayload(config, index, "instagram")
  if (config.provider === "facebook") return metaMessagingPayload(config, index, "page")
  if (config.provider === "tiktok") return tiktokPayload(config, index)
  return genericPayload(config, index)
}

function buildHeaders(config: LoadConfig, body: string): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "crmfy-load-test/1.0",
    "x-crmfy-load-test": "true",
  }

  if (config.metaAppSecret) {
    const signature = createHmac("sha256", config.metaAppSecret).update(body).digest("hex")
    headers["x-hub-signature-256"] = `sha256=${signature}`
  }

  if (config.loadTestSecret) {
    headers["x-load-test-secret"] = config.loadTestSecret
  }

  return headers
}

async function runOne(config: LoadConfig, index: number): Promise<RequestResult> {
  const payload = buildPayload(config, index)
  const body = JSON.stringify(payload)
  const started = performance.now()

  try {
    const response = await fetch(config.url, {
      method: config.method,
      headers: buildHeaders(config, body),
      body,
      signal: AbortSignal.timeout(config.timeoutMs),
    })
    const latencyMs = performance.now() - started
    return {
      ok: response.ok,
      status: response.status,
      latencyMs,
      error: response.ok ? null : response.statusText || `HTTP ${response.status}`,
    }
  } catch {
    return {
      ok: false,
      status: 0,
      latencyMs: performance.now() - started,
      error: "request_failed_or_timed_out",
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0
  const rank = Math.ceil((p / 100) * sortedValues.length) - 1
  return sortedValues[Math.max(0, Math.min(rank, sortedValues.length - 1))] ?? 0
}

function summarize(results: RequestResult[], durationMs: number) {
  const latencies = results.map((item) => item.latencyMs).sort((a, b) => a - b)
  const statusCounts = new Map<number, number>()
  const errors: string[] = []
  let ok = 0

  for (const result of results) {
    if (result.ok) ok += 1
    statusCounts.set(result.status, (statusCounts.get(result.status) ?? 0) + 1)
    if (!result.ok && result.error && errors.length < 10) {
      errors.push(`${result.status}: ${result.error}`)
    }
  }

  const statusObject: Record<string, number> = {}
  for (const [status, count] of statusCounts.entries()) {
    statusObject[String(status)] = count
  }

  return {
    total: results.length,
    ok,
    failed: results.length - ok,
    durationMs: Math.round(durationMs),
    requestsPerSecond: Number((results.length / (durationMs / 1000)).toFixed(2)),
    latencyMs: {
      p50: Math.round(percentile(latencies, 50)),
      p95: Math.round(percentile(latencies, 95)),
      p99: Math.round(percentile(latencies, 99)),
      max: Math.round(latencies.at(-1) ?? 0),
    },
    statuses: statusObject,
    errorSamples: errors,
  }
}

async function run(config: LoadConfig) {
  console.log(
    JSON.stringify(
      {
        provider: config.provider,
        url: config.url,
        total: config.total,
        concurrency: config.concurrency,
        ratePerSecond: config.ratePerSecond,
        timeoutMs: config.timeoutMs,
        uniqueUsers: config.uniqueUsers,
      },
      null,
      2
    )
  )

  const results: RequestResult[] = []
  let nextIndex = 0
  const started = performance.now()

  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex
      nextIndex += 1
      if (index >= config.total) return

      if (config.ratePerSecond > 0) {
        const targetElapsed = (index / config.ratePerSecond) * 1000
        const currentElapsed = performance.now() - started
        if (targetElapsed > currentElapsed) {
          await sleep(targetElapsed - currentElapsed)
        }
      }

      const result = await runOne(config, index)
      results.push(result)

      const completed = results.length
      if (completed % 1000 === 0 || completed === config.total) {
        const failed = results.filter((item) => !item.ok).length
        console.log(`progress ${completed}/${config.total} failed=${failed}`)
      }
    }
  }

  await Promise.all(Array.from({ length: config.concurrency }, () => worker()))
  const durationMs = performance.now() - started
  console.log(JSON.stringify(summarize(results, durationMs), null, 2))
}

async function main(): Promise<void> {
  const config = await parseArgs(process.argv.slice(2))
  await run(config)
}

main().catch((error: Error) => {
  console.error(error.message || "Load test failed")
  process.exit(1)
})
