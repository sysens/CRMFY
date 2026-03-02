type StatusCount = Record<number, number>
export {}

interface BenchmarkOptions {
  baseUrl: string
  endpointPath: string
  requests: number
  concurrency: number
  warmup: number
  email?: string
  password?: string
  workspaceId?: string
  cookie?: string
  period: string
  pipelineId?: string
  branchId?: string
  startDate?: string
  endDate?: string
  tzOffsetMinutes: number
}

interface CsrfResponse {
  csrfToken?: string
}

const COOKIE_NAME_VALUE_REGEX = /(?:^|,\s*)([^=;,\s]+)=([^;,\s]*)/g

function parseArgs(argv: string[]): BenchmarkOptions {
  const args = new Map<string, string>()
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue
    const withoutPrefix = arg.slice(2)
    const eq = withoutPrefix.indexOf("=")
    if (eq === -1) {
      args.set(withoutPrefix, "true")
      continue
    }
    const key = withoutPrefix.slice(0, eq)
    const value = withoutPrefix.slice(eq + 1)
    args.set(key, value)
  }

  const parseIntArg = (key: string, fallback: number): number => {
    const raw = args.get(key)
    if (!raw) return fallback
    const num = Number(raw)
    return Number.isFinite(num) ? Math.trunc(num) : fallback
  }

  const baseUrl = args.get("baseUrl") || process.env.BENCH_BASE_URL || "http://localhost:3000"
  const requests = Math.max(1, parseIntArg("requests", Number(process.env.BENCH_REQUESTS) || 120))
  const concurrency = Math.max(1, parseIntArg("concurrency", Number(process.env.BENCH_CONCURRENCY) || 12))
  const warmup = Math.max(0, parseIntArg("warmup", Number(process.env.BENCH_WARMUP) || 8))
  const period = args.get("period") || process.env.BENCH_PERIOD || "last7days"
  const tzOffsetMinutes = parseIntArg(
    "tzOffsetMinutes",
    Number(process.env.BENCH_TZ_OFFSET_MINUTES) || new Date().getTimezoneOffset()
  )

  const endpointParams = new URLSearchParams()
  endpointParams.set("period", period)
  endpointParams.set("tzOffsetMinutes", String(tzOffsetMinutes))

  const pipelineId = args.get("pipelineId") || process.env.BENCH_PIPELINE_ID
  if (pipelineId) endpointParams.set("pipelineId", pipelineId)

  const branchId = args.get("branchId") || process.env.BENCH_BRANCH_ID
  if (branchId) endpointParams.set("branchId", branchId)

  const startDate = args.get("startDate") || process.env.BENCH_START_DATE
  const endDate = args.get("endDate") || process.env.BENCH_END_DATE
  if (period === "custom") {
    if (!startDate || !endDate) {
      throw new Error("custom period uchun startDate va endDate kerak. Misol: --startDate=2026-02-01 --endDate=2026-02-15")
    }
    endpointParams.set("startDate", startDate)
    endpointParams.set("endDate", endDate)
  }

  const endpointPath = `/api/dashboard/stats?${endpointParams.toString()}`

  return {
    baseUrl: baseUrl.replace(/\/$/, ""),
    endpointPath,
    requests,
    concurrency,
    warmup,
    email: args.get("email") || process.env.BENCH_EMAIL,
    password: args.get("password") || process.env.BENCH_PASSWORD,
    workspaceId: args.get("workspaceId") || process.env.BENCH_WORKSPACE_ID,
    cookie: args.get("cookie") || process.env.BENCH_COOKIE,
    period,
    pipelineId,
    branchId,
    startDate,
    endDate,
    tzOffsetMinutes,
  }
}

function upsertCookiesFromSetCookieHeader(cookieJar: Map<string, string>, setCookieHeader: string | null): void {
  if (!setCookieHeader) return

  let match: RegExpExecArray | null
  while ((match = COOKIE_NAME_VALUE_REGEX.exec(setCookieHeader)) !== null) {
    const name = match[1]
    const value = match[2]
    if (!name) continue
    if (!value) continue
    cookieJar.set(name, value)
  }
}

function parseCookieHeader(rawCookie: string): Map<string, string> {
  const jar = new Map<string, string>()
  const parts = rawCookie.split(";")
  for (const part of parts) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const idx = trimmed.indexOf("=")
    if (idx <= 0) continue
    const name = trimmed.slice(0, idx).trim()
    const value = trimmed.slice(idx + 1).trim()
    if (!name || !value) continue
    jar.set(name, value)
  }
  return jar
}

function cookieJarToHeader(cookieJar: Map<string, string>): string {
  return Array.from(cookieJar.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join("; ")
}

function percentile(sortedDurationsMs: number[], p: number): number {
  if (sortedDurationsMs.length === 0) return 0
  const rank = Math.ceil((p / 100) * sortedDurationsMs.length) - 1
  const index = Math.max(0, Math.min(sortedDurationsMs.length - 1, rank))
  return sortedDurationsMs[index]
}

function avg(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

async function loginAndGetCookieHeader(options: BenchmarkOptions): Promise<string> {
  if (options.cookie) {
    const parsed = parseCookieHeader(options.cookie)
    const header = cookieJarToHeader(parsed)
    if (!header) throw new Error("Berilgan cookie yaroqsiz.")
    return header
  }

  if (!options.email || !options.password) {
    throw new Error("Login uchun --email va --password (yoki BENCH_EMAIL/BENCH_PASSWORD) kiriting.")
  }

  const cookieJar = new Map<string, string>()
  const csrfRes = await fetch(`${options.baseUrl}/api/auth/csrf`, { method: "GET" })
  upsertCookiesFromSetCookieHeader(cookieJar, csrfRes.headers.get("set-cookie"))

  if (!csrfRes.ok) {
    const body = await csrfRes.text()
    throw new Error(`CSRF olishda xato: ${csrfRes.status} ${body}`)
  }

  const csrfPayload = (await csrfRes.json()) as CsrfResponse
  const csrfToken = csrfPayload.csrfToken
  if (!csrfToken) {
    throw new Error("CSRF token qaytmadi.")
  }

  const loginRes = await fetch(`${options.baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrfToken,
      cookie: cookieJarToHeader(cookieJar),
    },
    body: JSON.stringify({
      email: options.email,
      password: options.password,
      workspaceId: options.workspaceId,
      rememberMe: false,
    }),
  })

  upsertCookiesFromSetCookieHeader(cookieJar, loginRes.headers.get("set-cookie"))

  if (!loginRes.ok) {
    const body = await loginRes.text()
    throw new Error(`Login xato: ${loginRes.status} ${body}`)
  }

  const cookieHeader = cookieJarToHeader(cookieJar)
  if (!cookieHeader) {
    throw new Error("Login bo'ldi, lekin session cookie olinmadi.")
  }
  return cookieHeader
}

async function timedGet(url: string, cookieHeader: string): Promise<{ durationMs: number; status: number }> {
  const startedAt = performance.now()
  const response = await fetch(url, {
    method: "GET",
    headers: { cookie: cookieHeader },
    cache: "no-store",
  })
  const finishedAt = performance.now()
  return { durationMs: finishedAt - startedAt, status: response.status }
}

async function runLoad(
  requestCount: number,
  concurrency: number,
  url: string,
  cookieHeader: string
): Promise<{ durations: number[]; statuses: StatusCount }> {
  const durations: number[] = []
  const statuses: StatusCount = {}
  let nextIndex = 0

  const worker = async (): Promise<void> => {
    while (true) {
      const current = nextIndex
      nextIndex += 1
      if (current >= requestCount) return

      try {
        const result = await timedGet(url, cookieHeader)
        durations.push(result.durationMs)
        statuses[result.status] = (statuses[result.status] || 0) + 1
      } catch {
        durations.push(Number.POSITIVE_INFINITY)
        statuses[0] = (statuses[0] || 0) + 1
      }
    }
  }

  const workers: Promise<void>[] = []
  for (let i = 0; i < concurrency; i += 1) {
    workers.push(worker())
  }

  await Promise.all(workers)
  return { durations, statuses }
}

function printSummary(
  label: string,
  durations: number[],
  statuses: StatusCount,
  startedAtMs: number,
  finishedAtMs: number
): void {
  const validDurations = durations.filter((d) => Number.isFinite(d))
  const sorted = [...validDurations].sort((a, b) => a - b)
  const totalWallMs = finishedAtMs - startedAtMs
  const throughput = totalWallMs > 0 ? (validDurations.length * 1000) / totalWallMs : 0

  const p50 = percentile(sorted, 50)
  const p95 = percentile(sorted, 95)
  const p99 = percentile(sorted, 99)
  const min = sorted.length > 0 ? sorted[0] : 0
  const max = sorted.length > 0 ? sorted[sorted.length - 1] : 0
  const average = avg(validDurations)

  console.log(`\n=== ${label} ===`)
  console.log(`Requests: ${durations.length}, Success timed: ${validDurations.length}`)
  console.log(`Statuslar: ${JSON.stringify(statuses)}`)
  console.log(`Throughput: ${throughput.toFixed(2)} req/s`)
  console.log(`min=${min.toFixed(1)}ms avg=${average.toFixed(1)}ms p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms p99=${p99.toFixed(1)}ms max=${max.toFixed(1)}ms`)
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  const endpointUrl = `${options.baseUrl}${options.endpointPath}`

  console.log("Dashboard benchmark start")
  console.log(`URL: ${endpointUrl}`)
  console.log(`Config: requests=${options.requests}, concurrency=${options.concurrency}, warmup=${options.warmup}`)

  const cookieHeader = await loginAndGetCookieHeader(options)

  if (options.warmup > 0) {
    const warmupStart = performance.now()
    const warmup = await runLoad(options.warmup, Math.min(options.concurrency, options.warmup), endpointUrl, cookieHeader)
    const warmupEnd = performance.now()
    printSummary("WARMUP", warmup.durations, warmup.statuses, warmupStart, warmupEnd)
  }

  const testStart = performance.now()
  const run = await runLoad(options.requests, options.concurrency, endpointUrl, cookieHeader)
  const testEnd = performance.now()
  printSummary("MEASURED", run.durations, run.statuses, testStart, testEnd)

  const hasNon200 = Object.entries(run.statuses).some(([status, count]) => status !== "200" && count > 0)
  if (hasNon200) {
    console.log("\nOgohlantirish: non-200 statuslar bor, p95/p99 natijasi to'liq sog'lom bo'lmasligi mumkin.")
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Benchmark xato: ${message}`)
  process.exit(1)
})
