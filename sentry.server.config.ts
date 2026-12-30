// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import {
  getSentryEnvironment,
  getSentryRelease,
  getSentrySamplingName,
  getServerSentryDsn,
  isSentryEnabledForCurrentRuntime,
  SENTRY_DATA_COLLECTION,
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
    tracesSampler: (samplingContext) => getSentryTraceSampleRateForName(getSentrySamplingName(samplingContext)),
    // The default 'stream' mode ignores beforeSendTransaction, which drops health and cron traces
    traceLifecycle: 'static',

    // Disable logs in production to reduce quota usage
    beforeSendLog: (log) => (process.env.NODE_ENV === 'production' ? null : log),

    // Disable PII to reduce data sent
    dataCollection: SENTRY_DATA_COLLECTION,
    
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
