// This file configures the initialization of Sentry for edge features (middleware, edge routes, and so on).
// The config you add here will be used whenever one of the edge features is loaded.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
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
