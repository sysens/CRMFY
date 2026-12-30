// Sentry 11 collects user info, cookies, bodies and query data unless each is turned off here.
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { variables: false },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  frameContextLines: 7,
}

// Next.js starts its request span as a bare "GET", so the sampler has to read the path from the attributes.
export function getSentrySamplingName(context: { name: string; attributes?: Record<string, unknown> }): string {
  return String(context.attributes?.["url.path"] ?? context.attributes?.["http.target"] ?? context.name).replace(/\?.*$/, "")
}

function isTruthy(value: string | undefined): boolean {
  return value === "1" || value === "true"
}

export function getBrowserSentryDsn(): string | undefined {
  return process.env.NEXT_PUBLIC_SENTRY_DSN
}

export function getServerSentryDsn(): string | undefined {
  return process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
}

export function getSentryEnvironment(): string {
  return (
    process.env.SENTRY_ENVIRONMENT ||
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ||
    process.env.NODE_ENV ||
    "unknown"
  )
}

export function getSentryRelease(): string | undefined {
  return (
    process.env.SENTRY_RELEASE ||
    process.env.NEXT_PUBLIC_SENTRY_RELEASE ||
    process.env.GITHUB_SHA ||
    process.env.COMMIT_SHA
  )
}

export function isSentryEnabledForCurrentRuntime(): boolean {
  const dsn = typeof window === "undefined" ? getServerSentryDsn() : getBrowserSentryDsn()
  if (!dsn) {
    return false
  }

  if (process.env.NODE_ENV === "production") {
    return true
  }

  return (
    isTruthy(process.env.ENABLE_SENTRY_DEV) ||
    isTruthy(process.env.NEXT_PUBLIC_ENABLE_SENTRY_DEV)
  )
}

export function isBrowserReplayEnabled(): boolean {
  return isSentryEnabledForCurrentRuntime() && isTruthy(process.env.NEXT_PUBLIC_ENABLE_SENTRY_REPLAY)
}
