import * as Sentry from "@sentry/nextjs"

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1, // 1% in production
  debug: false,
  environment: process.env.NODE_ENV,
  replaysSessionSampleRate: 0.01, // 1% of sessions
  replaysOnErrorSampleRate: 0.1, // 10% of errors
  integrations: [
    Sentry.replayIntegration(),
  ],
  beforeSend(event) {
    // Filter out monitoring requests
    if (event.request?.url?.includes('monitoring')) {
      return null
    }
    return event
  },
})
