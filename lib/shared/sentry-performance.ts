const PRODUCTION_DEFAULT_SAMPLE_RATE = 0.05
const DEVELOPMENT_DEFAULT_SAMPLE_RATE = 1
const PRODUCTION_HIGH_VALUE_SAMPLE_RATE = 0.2

const IGNORED_TRANSACTION_PARTS = [
  "/monitoring",
  "/healthz",
  "/api/health",
  "/api/metrics",
  "/api/cron",
] as const

const HIGH_VALUE_TRANSACTION_PARTS = [
  "/dashboard",
  "/api/dashboard",
  "/api/analytics",
  "/api/deals",
  "/api/leads",
  "/api/inbox",
  "/applications",
  "/deals",
  "/leads",
  "/inbox",
] as const

function parseSampleRate(values: ReadonlyArray<string | undefined>, fallback: number): number {
  for (const value of values) {
    if (!value) continue
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
      return parsed
    }
  }

  return fallback
}

export function shouldDropSentryTransaction(transactionName: string | undefined): boolean {
  if (!transactionName) {
    return false
  }

  return IGNORED_TRANSACTION_PARTS.some((part) => transactionName.includes(part))
}

export function getSentryTraceSampleRateForName(transactionName: string | undefined): number {
  if (shouldDropSentryTransaction(transactionName)) {
    return 0
  }

  const defaultFallback = process.env.NODE_ENV === "production"
    ? PRODUCTION_DEFAULT_SAMPLE_RATE
    : DEVELOPMENT_DEFAULT_SAMPLE_RATE
  const highValueFallback = process.env.NODE_ENV === "production"
    ? PRODUCTION_HIGH_VALUE_SAMPLE_RATE
    : DEVELOPMENT_DEFAULT_SAMPLE_RATE

  const defaultRate = parseSampleRate(
    [process.env.SENTRY_TRACES_SAMPLE_RATE, process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE],
    defaultFallback
  )
  const highValueRate = parseSampleRate(
    [
      process.env.SENTRY_HIGH_VALUE_TRACE_SAMPLE_RATE,
      process.env.NEXT_PUBLIC_SENTRY_HIGH_VALUE_TRACE_SAMPLE_RATE,
    ],
    highValueFallback
  )

  if (!transactionName) {
    return defaultRate
  }

  return HIGH_VALUE_TRANSACTION_PARTS.some((part) => transactionName.includes(part))
    ? highValueRate
    : defaultRate
}
