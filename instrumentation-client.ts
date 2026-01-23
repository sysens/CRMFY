// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tunnel: "/monitoring",

  // Add optional integrations for additional features
  integrations: [Sentry.replayIntegration()],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1,
  
  // Disable logs in production
  enableLogs: process.env.NODE_ENV !== 'production',

  // Define how likely Replay events are sampled.
  replaysSessionSampleRate: 0.01, // 1% in production
  replaysOnErrorSampleRate: 0.1, // 10% on errors

  // Disable PII in production
  sendDefaultPii: process.env.NODE_ENV !== 'production',
  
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
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
