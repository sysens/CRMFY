// Sentry for edge features (middleware, edge routes).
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

    beforeSendTransaction(event) {
      if (shouldDropSentryTransaction(event.transaction)) {
        return null
      }
      return event
    },
  });
}
