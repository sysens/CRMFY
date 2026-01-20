import * as Sentry from "@sentry/nextjs"

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1, // 1% in production
  debug: false,
  environment: process.env.NODE_ENV,
  
  // Keep session tracking enabled
  autoSessionTracking: true,
  
  replaysSessionSampleRate: 0.01, // 1% of sessions
  replaysOnErrorSampleRate: 0.1, // 10% of errors
  integrations: [
    Sentry.replayIntegration(),
  ],
  
  // Transport options to handle 405 errors gracefully
  transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
  transportOptions: {
    // Retry failed requests
    shouldRetry: (statusCode) => {
      // Don't retry 405 errors
      if (statusCode === 405) return false
      return statusCode >= 500
    },
  },
  
  beforeSend(event) {
    // Filter out monitoring requests
    if (event.request?.url?.includes('monitoring')) {
      return null
    }
    // Filter out 404 errors
    if (event.request?.url && event.contexts?.response?.status_code === 404) {
      return null
    }
    return event
  },
  
  // Ignore 405 errors in console
  beforeSendTransaction(transaction) {
    return transaction
  },
})
