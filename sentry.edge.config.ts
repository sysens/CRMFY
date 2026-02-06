// Sentry for edge features (middleware, edge routes).
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.SENTRY_DSN,

  // Reduce sample rate to avoid quota limits
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1,

  // Disable logs in production to reduce quota usage
  enableLogs: process.env.NODE_ENV !== 'production',

  // Disable PII to reduce data sent
  sendDefaultPii: false,
});
