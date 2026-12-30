import * as Sentry from "@sentry/nextjs"
import { logger } from "./logger"
import {
  getSentryEnvironment,
  getSentryRelease,
  getSentrySamplingName,
  getServerSentryDsn,
  isSentryEnabledForCurrentRuntime,
  SENTRY_DATA_COLLECTION,
} from "@/lib/shared/sentry-runtime"
import {
  getSentryTraceSampleRateForName,
  shouldDropSentryTransaction,
} from "@/lib/shared/sentry-performance"

let sentryInitialized = false

function initSentry() {
  if (sentryInitialized) return
  const dsn = getServerSentryDsn()
  if (!dsn || !isSentryEnabledForCurrentRuntime()) return
  if (Sentry.getClient()) {
    sentryInitialized = true
    return
  }

  Sentry.init({
    dsn,
    environment: getSentryEnvironment(),
    release: getSentryRelease(),
    tracesSampler: (samplingContext) => getSentryTraceSampleRateForName(getSentrySamplingName(samplingContext)),
    // The default 'stream' mode ignores beforeSendTransaction, which drops health and cron traces
    traceLifecycle: 'static',
    beforeSendLog: () => null,
    dataCollection: SENTRY_DATA_COLLECTION,
    integrations: [
      Sentry.httpIntegration(),
    ],
    beforeSend(event, hint) {
      const error = hint.originalException as Error
      if (error?.message?.includes('ECONNRESET') || 
          error?.message?.includes('ETIMEDOUT')) {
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
  })

  sentryInitialized = true
}

export function captureError(
  error: unknown, 
  context?: Record<string, unknown>,
  level: 'error' | 'warning' | 'info' = 'error'
) {
  const dsn = getServerSentryDsn()
  
  logger.error({ err: error, ...context }, 'Error captured')

  if (!dsn || !isSentryEnabledForCurrentRuntime()) return
  initSentry()

  Sentry.withScope((scope) => {
    scope.setLevel(level)
    if (context) {
      Object.entries(context).forEach(([key, value]) => {
        scope.setExtra(key, value as unknown)
      })
    }
    Sentry.captureException(error)
  })
}

export function captureMessage(message: string, context?: Record<string, unknown>) {
  const dsn = getServerSentryDsn()
  
  logger.info({ ...context }, message)

  if (!dsn || !isSentryEnabledForCurrentRuntime()) return
  initSentry()

  Sentry.withScope((scope) => {
    if (context) {
      Object.entries(context).forEach(([key, value]) => {
        scope.setExtra(key, value as unknown)
      })
    }
    Sentry.captureMessage(message)
  })
}

export function setUser(user: { id: string; email?: string; workspaceId?: string }) {
  if (!getServerSentryDsn() || !isSentryEnabledForCurrentRuntime()) return
  initSentry()
  
  Sentry.setUser({
    id: user.id,
    email: user.email,
  })
  
  if (user.workspaceId) {
    Sentry.setTag('workspaceId', user.workspaceId)
  }
}

export function clearUser() {
  if (!getServerSentryDsn() || !isSentryEnabledForCurrentRuntime()) return
  Sentry.setUser(null)
}

export function startTransaction(name: string, op: string) {
  if (!getServerSentryDsn() || !isSentryEnabledForCurrentRuntime()) return null
  initSentry()
  
  return Sentry.startInactiveSpan({ name, op })
}

export interface MetricData {
  name: string
  value: number
  tags?: Record<string, string>
  timestamp?: number
}

const metricsBuffer: MetricData[] = []
const METRICS_BUFFER_SIZE = 100
const METRICS_FLUSH_INTERVAL = 60000

export function recordMetric(data: MetricData) {
  const metric = {
    ...data,
    timestamp: data.timestamp ?? Date.now(),
  }
  
  metricsBuffer.push(metric)
  
  if (metricsBuffer.length >= METRICS_BUFFER_SIZE) {
    flushMetrics()
  }
  
  logger.debug({ metric }, 'Metric recorded')
}

export function flushMetrics() {
  if (metricsBuffer.length === 0) return
  
  const metrics = metricsBuffer.splice(0, metricsBuffer.length)
  
  logger.info({ metricsCount: metrics.length }, 'Metrics flushed')
}

if (typeof setInterval !== 'undefined') {
  setInterval(flushMetrics, METRICS_FLUSH_INTERVAL)
}

export function trackDatabaseQuery(query: string, durationMs: number, success: boolean) {
  recordMetric({
    name: 'database.query.duration',
    value: durationMs,
    tags: {
      success: String(success),
      slow: String(durationMs > 100),
    },
  })

  if (durationMs > 1000) {
    captureMessage('Slow database query detected', {
      query: query.substring(0, 200),
      durationMs,
    })
  }
}

export function trackApiRequest(
  path: string, 
  method: string, 
  statusCode: number, 
  durationMs: number
) {
  recordMetric({
    name: 'api.request.duration',
    value: durationMs,
    tags: {
      path,
      method,
      statusCode: String(statusCode),
      success: String(statusCode < 400),
    },
  })
}

export function trackQueueJob(
  queueName: string, 
  success: boolean, 
  durationMs: number
) {
  recordMetric({
    name: 'queue.job.duration',
    value: durationMs,
    tags: {
      queue: queueName,
      success: String(success),
    },
  })
}
