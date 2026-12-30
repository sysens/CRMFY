// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { config as configureZod } from "zod/v4/core";
import {
  getBrowserSentryDsn,
  getSentryEnvironment,
  getSentryRelease,
  isBrowserReplayEnabled,
  isSentryEnabledForCurrentRuntime,
  SENTRY_DATA_COLLECTION,
} from "@/lib/shared/sentry-runtime";
import {
  getSentryTraceSampleRateForName,
  shouldDropSentryTransaction,
} from "@/lib/shared/sentry-performance";
import { shouldDropClientSentryEvent } from "@/lib/shared/sentry-event-filter";

// CSP eval'ni taqiqlaydi: zod uni sinab ko'rmasin, aks holda Firefox konsolida xato chiqadi
configureZod({ jitless: true })

const sentryEnabled = isSentryEnabledForCurrentRuntime()
const replayEnabled = isBrowserReplayEnabled()

if (sentryEnabled) {
  Sentry.init({
    dsn: getBrowserSentryDsn(),
    tunnel: "/monitoring",
    environment: getSentryEnvironment(),
    release: getSentryRelease(),

    // Replay injects runtime <style> tags which violate our strict CSP unless explicitly opted in.
    integrations: replayEnabled ? [Sentry.replayIntegration()] : [],

    tracesSampler: (samplingContext) => getSentryTraceSampleRateForName(samplingContext.name),
    // The default 'stream' mode ignores beforeSendTransaction, which drops health and cron traces
    traceLifecycle: 'static',
    beforeSendLog: (log) => (process.env.NODE_ENV === 'production' ? null : log),
    replaysSessionSampleRate: replayEnabled ? 0.1 : 0,
    replaysOnErrorSampleRate: replayEnabled ? 1.0 : 0,
    dataCollection: { ...SENTRY_DATA_COLLECTION, userInfo: process.env.NODE_ENV !== 'production' },
    
    beforeSend(event) {
      if (shouldDropClientSentryEvent(event)) {
        return null
      }
      if (event.request?.url?.includes('monitoring')) {
        return null
      }
      if (event.request?.url && event.contexts?.response?.status_code === 404) {
        return null
      }
      if (event.contexts?.response?.status_code === 405) {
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

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
