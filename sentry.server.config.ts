// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: "https://75ea038a23d2554719835c569383324b@o4508101743280128.ingest.us.sentry.io/4510741220622336",

  // Reduce sample rate to avoid quota limits
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.01 : 0.1,

  // Disable logs in production to reduce quota usage
  enableLogs: process.env.NODE_ENV !== 'production',

  // Disable PII to reduce data sent
  sendDefaultPii: false,
  
  beforeSend(event) {
    // Filter out monitoring/health check requests
    if (event.request?.url?.includes('/api/health') || 
        event.request?.url?.includes('/monitoring') ||
        event.request?.url?.includes('/api/cron')) {
      return null
    }
    return event
  },
});
