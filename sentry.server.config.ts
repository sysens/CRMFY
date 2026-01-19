// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

const IS_PRODUCTION = process.env.NODE_ENV === "production";

Sentry.init({
  dsn: process.env.SENTRY_DSN || "https://6b4198d302ed6d1d2daa19e784fec2d4@o4508101743280128.ingest.us.sentry.io/4510727010582528",

  tracesSampleRate: IS_PRODUCTION ? 0.1 : 1,

  profilesSampleRate: IS_PRODUCTION ? 0.1 : 1,

  enableLogs: true,

  sendDefaultPii: true,

  integrations: [
    Sentry.httpIntegration(),
    Sentry.prismaIntegration(),
  ],

  beforeSend(event) {
    if (event.request?.url?.includes('/api/health')) {
      return null;
    }
    return event;
  },

  ignoreErrors: [
    'ECONNRESET',
    'ENOTFOUND',
    'fetch failed',
    'AbortError',
  ],
});
