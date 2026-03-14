// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import {
  getBrowserSentryDsn,
  isBrowserReplayEnabled,
  isSentryEnabledForCurrentRuntime,
} from "@/lib/shared/sentry-runtime";

const sentryEnabled = isSentryEnabledForCurrentRuntime()
const replayEnabled = isBrowserReplayEnabled()

if (sentryEnabled) {
  Sentry.init({
    dsn: getBrowserSentryDsn(),
    tunnel: "/monitoring",

    // Replay injects runtime <style> tags which violate our strict CSP unless explicitly opted in.
    integrations: replayEnabled ? [Sentry.replayIntegration()] : [],

    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1,
    enableLogs: process.env.NODE_ENV !== 'production',
    replaysSessionSampleRate: replayEnabled ? 0.01 : 0,
    replaysOnErrorSampleRate: replayEnabled ? 0.1 : 0,
    sendDefaultPii: process.env.NODE_ENV !== 'production',
    
    beforeSend(event) {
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
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
