// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import {
  getSentryEnvironment,
  getSentryRelease,
  getServerSentryDsn,
  isSentryEnabledForCurrentRuntime,
} from "@/lib/shared/sentry-runtime";
import {
  getSentryTraceSampleRateForName,
  shouldDropSentryTransaction,
} from "@/lib/shared/sentry-performance";

if (isSentryEnabledForCurrentRuntime()) {
  Sentry.init({
    dsn: getServerSentryDsn(),
    environment: getSentryEnvironment(),
    release: getSentryRelease(),
    tracesSampler: (samplingContext) => getSentryTraceSampleRateForName(samplingContext.name),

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

    beforeSendTransaction(event) {
      if (shouldDropSentryTransaction(event.transaction)) {
        return null
      }
      return event
    },
  });
}
