/**
 * Telegram Service Metrics
 * Simple in-memory metrics for telegram-service
 */

import { logger } from './logger'

interface MetricCounters {
  mediaDownloads: { success: number; failed: number }
  messagesSent: { success: number; failed: number }
  authAttempts: { success: number; failed: number }
  /** Redis PUBLISH outcomes (delivered = at least one subscriber received it). */
  redisPublishes: { delivered: number; noSubscribers: number; failed: number }
  /** Inbound updates recovered by the GetDifference catch-up. */
  catchUp: { runs: number; failedRuns: number; replayedMessages: number }
  activeConnections: number
}

const metrics: MetricCounters = {
  mediaDownloads: { success: 0, failed: 0 },
  messagesSent: { success: 0, failed: 0 },
  authAttempts: { success: 0, failed: 0 },
  redisPublishes: { delivered: 0, noSubscribers: 0, failed: 0 },
  catchUp: { runs: 0, failedRuns: 0, replayedMessages: 0 },
  activeConnections: 0,
}

export function trackMediaDownload(success: boolean, sizeBytes?: number) {
  if (success) {
    metrics.mediaDownloads.success++
    logger.debug(`Media download success - Size: ${sizeBytes || 'unknown'} bytes`)
  } else {
    metrics.mediaDownloads.failed++
    logger.debug('Media download failed')
  }
}

export function trackMessageSent(success: boolean) {
  if (success) {
    metrics.messagesSent.success++
  } else {
    metrics.messagesSent.failed++
  }
}

export function trackAuthAttempt(success: boolean) {
  if (success) {
    metrics.authAttempts.success++
  } else {
    metrics.authAttempts.failed++
  }
}

export function trackRedisPublish(outcome: 'delivered' | 'no_subscribers' | 'failed') {
  if (outcome === 'delivered') {
    metrics.redisPublishes.delivered++
  } else if (outcome === 'no_subscribers') {
    metrics.redisPublishes.noSubscribers++
  } else {
    metrics.redisPublishes.failed++
  }
}

export function trackCatchUpRun(success: boolean, replayedMessages: number) {
  metrics.catchUp.runs++
  if (!success) metrics.catchUp.failedRuns++
  metrics.catchUp.replayedMessages += Math.max(0, replayedMessages)
}

export function setActiveConnections(count: number) {
  metrics.activeConnections = count
}

export function setIdleConnections(count: number) {
  // For now, just log - we could track idle connections separately if needed
  logger.debug(`Idle connections set to: ${count}`)
}

export function getMetrics() {
  return {
    ...metrics,
    mediaDownloads: { ...metrics.mediaDownloads },
    messagesSent: { ...metrics.messagesSent },
    authAttempts: { ...metrics.authAttempts },
    redisPublishes: { ...metrics.redisPublishes },
    catchUp: { ...metrics.catchUp },
  }
}

export function resetMetrics() {
  metrics.mediaDownloads = { success: 0, failed: 0 }
  metrics.messagesSent = { success: 0, failed: 0 }
  metrics.authAttempts = { success: 0, failed: 0 }
  metrics.redisPublishes = { delivered: 0, noSubscribers: 0, failed: 0 }
  metrics.catchUp = { runs: 0, failedRuns: 0, replayedMessages: 0 }
  metrics.activeConnections = 0
}

logger.info('Telegram service metrics initialized')
