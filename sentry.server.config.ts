// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { getServerSentryDsn, isSentryEnabledForCurrentRuntime } from "@/lib/shared/sentry-runtime";

if (isSentryEnabledForCurrentRuntime()) {
  Sentry.init({
    dsn: getServerSentryDsn(),

    // Reduce sample rate to avoid quota limits
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1,

    // Disable logs in production to reduce quota usage
    enableLogs: process.env.NODE_ENV !== 'production',

    // Disable PII to reduce data sent
    sendDefaultPii: false,
    
    beforeSend(event) {
      if (event.request?.url?.includes('/api/health') || 
          event.request?.url?.includes('/monitoring') ||
          event.request?.url?.includes('/api/cron')) {
        return null
      }
      return event
    },
  });
}
