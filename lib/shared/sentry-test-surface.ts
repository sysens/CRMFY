export function isSentryTestSurfaceEnabled(): boolean {
  return process.env.ENABLE_SENTRY_TEST_ROUTES === "1" || process.env.NODE_ENV === "development"
}
