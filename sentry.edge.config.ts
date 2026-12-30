// Sentry for edge features (middleware, edge routes).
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

    beforeSendTransaction(event) {
      if (shouldDropSentryTransaction(event.transaction)) {
        return null
      }
      return event
    },
  });
}
