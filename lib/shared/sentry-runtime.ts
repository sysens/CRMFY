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
