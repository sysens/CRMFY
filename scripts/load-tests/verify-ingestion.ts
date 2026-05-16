import { PrismaClient } from "@prisma/client"

type SourceKey =
  | "webform"
  | "zernioInstagram"
  | "zernioFacebook"
  | "zernioTikTok"
  | "telegram"
  | "whatsappWeb"
  | "tiktok"

interface IngestionSourceSummary {
  attempted: number
  accepted: number
  failed: number
}

interface IngestionSummary {
  runId: string
  sources: Partial<Record<SourceKey, IngestionSourceSummary>>
}

interface CountRow {
  count: string
}

interface VerificationRow {
  source: SourceKey
  label: string
  expectedAccepted: number
  stored: number
  missing: number
  note: string
}

const prisma = new PrismaClient()

const sourceLabels: Record<SourceKey, string> = {
  webform: "Webform",
  zernioInstagram: "Zernio Instagram",
  zernioFacebook: "Zernio Facebook",
  zernioTikTok: "Zernio TikTok",
  telegram: "Telegram",
  whatsappWeb: "WhatsApp Web",
  tiktok: "TikTok",
}

function printHelp(): never {
  console.log(`
CRMFY ingestion verifier

Usage:
  bun run load:verify -- --run-id=k6-... --summary=k6-ingestion-summary.json

Options:
  --run-id                 K6_RUN_ID qiymati
  --summary                K6 summary JSON path (default: k6-ingestion-summary.json)
  --workspace-id           Ixtiyoriy workspace filter
  --webform-id             Ixtiyoriy webform filter
  --wait-ms                Missing row bo'lsa shu vaqtgacha qayta tekshiradi
  --interval-ms            --wait-ms uchun polling intervali (default: 1000)
  --expected-webform       Summary bo'lmasa qo'lda expected count
  --expected-zernio-instagram
  --expected-zernio-facebook
  --expected-zernio-tiktok
  --expected-telegram
  --expected-whatsapp-web
  --expected-tiktok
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

function parseArgs(argv: string[]) {
  if (argv.includes("--help") || argv.includes("-h")) printHelp()

  let runId = process.env.K6_RUN_ID ?? ""
  let summaryPath = "k6-ingestion-summary.json"
  let workspaceId: string | null = null
  let webformId: string | null = null
  let waitMs = 0
  let intervalMs = 1000
  const expected = new Map<SourceKey, number>()

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? ""
    if (arg === "--") continue
    if (!arg.startsWith("--")) continue

    const value = readArgValue(argv, index)
    if (!arg.includes("=")) index += 1
    const key = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg

    if (key === "--run-id") runId = value
    else if (key === "--summary") summaryPath = value
    else if (key === "--workspace-id") workspaceId = value
    else if (key === "--webform-id") webformId = value
    else if (key === "--wait-ms") waitMs = parseCount(key, value)
    else if (key === "--interval-ms") intervalMs = Math.max(100, parseCount(key, value))
    else if (key === "--expected-webform") expected.set("webform", parseCount(key, value))
    else if (key === "--expected-zernio-instagram") expected.set("zernioInstagram", parseCount(key, value))
    else if (key === "--expected-zernio-facebook") expected.set("zernioFacebook", parseCount(key, value))
    else if (key === "--expected-zernio-tiktok") expected.set("zernioTikTok", parseCount(key, value))
    else if (key === "--expected-telegram") expected.set("telegram", parseCount(key, value))
    else if (key === "--expected-whatsapp-web") expected.set("whatsappWeb", parseCount(key, value))
    else if (key === "--expected-tiktok") expected.set("tiktok", parseCount(key, value))
    else throw new Error(`Unknown option: ${key}`)
  }

  if (!runId) throw new Error("--run-id is required")

  return { runId, summaryPath, workspaceId, webformId, waitMs, intervalMs, expected }
}

function parseCount(name: string, value: string): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative number`)
  }
  return Math.floor(parsed)
}

async function readSummary(path: string): Promise<IngestionSummary | null> {
  const file = Bun.file(path)
  if (!(await file.exists())) return null
  const parsed = JSON.parse(await file.text()) as IngestionSummary
  return parsed
}

function firstCount(rows: CountRow[]): number {
  return Number(rows[0]?.count ?? "0")
}

async function countWebform(runId: string, workspaceId: string | null, webformId: string | null): Promise<number> {
  if (workspaceId && webformId) {
    const rows = await prisma.$queryRaw<CountRow[]>`
      SELECT COUNT(*)::text AS count
      FROM "WebformSubmission"
      WHERE "payloadJson"->>'k6RunId' = ${runId}
        AND "workspaceId" = ${workspaceId}
        AND "webformId" = ${webformId}
    `
    return firstCount(rows)
  }

  if (workspaceId) {
    const rows = await prisma.$queryRaw<CountRow[]>`
      SELECT COUNT(*)::text AS count
      FROM "WebformSubmission"
      WHERE "payloadJson"->>'k6RunId' = ${runId}
        AND "workspaceId" = ${workspaceId}
    `
    return firstCount(rows)
  }

  if (webformId) {
    const rows = await prisma.$queryRaw<CountRow[]>`
      SELECT COUNT(*)::text AS count
      FROM "WebformSubmission"
      WHERE "payloadJson"->>'k6RunId' = ${runId}
        AND "webformId" = ${webformId}
    `
    return firstCount(rows)
  }

  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::text AS count
    FROM "WebformSubmission"
    WHERE "payloadJson"->>'k6RunId' = ${runId}
  `
  return firstCount(rows)
}

async function countWebhookLog(provider: string, prefix: string, workspaceId: string | null): Promise<number> {
  if (workspaceId) {
    const rows = await prisma.$queryRaw<CountRow[]>`
      SELECT COUNT(*)::text AS count
      FROM "WebhookLog"
      WHERE "provider"::text = ${provider}
        AND starts_with("externalEventId", ${prefix})
        AND "workspaceId" = ${workspaceId}
    `
    return firstCount(rows)
  }

  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::text AS count
    FROM "WebhookLog"
    WHERE "provider"::text = ${provider}
      AND starts_with("externalEventId", ${prefix})
  `
  return firstCount(rows)
}

async function countMessage(prefix: string, workspaceId: string | null): Promise<number> {
  if (workspaceId) {
    const rows = await prisma.$queryRaw<CountRow[]>`
      SELECT COUNT(*)::text AS count
      FROM "Message"
      WHERE starts_with(COALESCE("externalMessageId", ''), ${prefix})
        AND "workspaceId" = ${workspaceId}
    `
    return firstCount(rows)
  }

  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::text AS count
    FROM "Message"
    WHERE starts_with(COALESCE("externalMessageId", ''), ${prefix})
  `
  return firstCount(rows)
}

function expectedCount(
  source: SourceKey,
  summary: IngestionSummary | null,
  manualExpected: Map<SourceKey, number>
): number {
  const manual = manualExpected.get(source)
  if (manual !== undefined) return manual
  return summary?.sources[source]?.accepted ?? 0
}

async function verifySource(
  source: SourceKey,
  runId: string,
  workspaceId: string | null,
  webformId: string | null,
  expectedAccepted: number
): Promise<VerificationRow> {
  let stored = 0
  let note = "stored rows"

  if (source === "webform") {
    stored = await countWebform(runId, workspaceId, webformId)
    note = "WebformSubmission rows with payloadJson.k6RunId"
  } else if (source === "zernioInstagram") {
    stored = await countWebhookLog("instagram", `zernio:${runId}:instagram:`, workspaceId)
    note = "WebhookLog received rows; Zernio route then starts inbox sync"
  } else if (source === "zernioFacebook") {
    stored = await countWebhookLog("facebook", `zernio:${runId}:facebook:`, workspaceId)
    note = "WebhookLog received rows; Zernio route then starts inbox sync"
  } else if (source === "zernioTikTok") {
    stored = await countWebhookLog("tiktok", `zernio:${runId}:tiktok:`, workspaceId)
    note = "WebhookLog received rows; Zernio route then starts inbox sync"
  } else if (source === "telegram") {
    stored = await countWebhookLog("telegram", `load-test:${runId}:`, workspaceId)
    note = "Telegram load-test WebhookLog rows after message persistence"
  } else if (source === "whatsappWeb") {
    stored = await countMessage(`wa-web-load:${runId}:`, workspaceId)
    note = "Message rows by WhatsApp Web externalMessageId"
  } else if (source === "tiktok") {
    stored = await countMessage(`tt-load:${runId}:`, workspaceId)
    note = "Message rows by TikTok externalMessageId"
  }

  return {
    source,
    label: sourceLabels[source],
    expectedAccepted,
    stored,
    missing: Math.max(0, expectedAccepted - stored),
    note,
  }
}

function printRows(runId: string, rows: VerificationRow[]): void {
  console.log(`CRMFY ingestion verify — runId=${runId}`)
  console.log("----------------------------------------------------------------")
  for (const row of rows) {
    if (row.expectedAccepted === 0 && row.stored === 0) continue
    const status = row.missing === 0 ? "OK" : "MISSING"
    console.log(
      `${status.padEnd(8)} ${row.label.padEnd(18)} accepted=${row.expectedAccepted} stored=${row.stored} missing=${row.missing}`
    )
    console.log(`         ${row.note}`)
  }
  console.log("----------------------------------------------------------------")
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function collectRows(
  sources: readonly SourceKey[],
  runId: string,
  workspaceId: string | null,
  webformId: string | null,
  summary: IngestionSummary | null,
  expected: Map<SourceKey, number>
): Promise<VerificationRow[]> {
  const rows: VerificationRow[] = []
  for (const source of sources) {
    const expectedAccepted = expectedCount(source, summary, expected)
    rows.push(
      await verifySource(
        source,
        runId,
        workspaceId,
        webformId,
        expectedAccepted
      )
    )
  }
  return rows
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const summary = await readSummary(args.summaryPath)
  const sources: SourceKey[] = [
    "webform",
    "zernioInstagram",
    "zernioFacebook",
    "zernioTikTok",
    "telegram",
    "whatsappWeb",
    "tiktok",
  ]

  const startedAt = Date.now()
  let rows = await collectRows(sources, args.runId, args.workspaceId, args.webformId, summary, args.expected)

  while (rows.some((row) => row.missing > 0) && Date.now() - startedAt < args.waitMs) {
    await sleep(args.intervalMs)
    rows = await collectRows(sources, args.runId, args.workspaceId, args.webformId, summary, args.expected)
  }

  printRows(args.runId, rows)
  console.log(JSON.stringify({ runId: args.runId, rows }, null, 2))

  if (rows.some((row) => row.missing > 0)) {
    process.exitCode = 1
  }
}

main()
  .catch((error: Error) => {
    console.error(error.message || "Ingestion verification failed")
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
