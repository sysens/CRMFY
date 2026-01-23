import * as Sentry from "@sentry/nextjs"

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tunnel: "/monitoring",
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1,
  debug: false,
  environment: process.env.NODE_ENV,
  replaysSessionSampleRate: 0.01,
  replaysOnErrorSampleRate: 0.1,
  integrations: [
    Sentry.replayIntegration(),
  ], 
  beforeSend(event) {
    // Filter out monitoring requests
    if (event.request?.url?.includes('monitoring')) {
      return null
    }
    // Filter out 404 errors
    if (event.request?.url && event.contexts?.response?.status_code === 404) {
      return null
    }
    // Filter out 405 errors (Next.js Server Actions)
    if (event.contexts?.response?.status_code === 405) {
      return null
    }
    return event
  },
})
