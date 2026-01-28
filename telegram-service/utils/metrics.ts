/**
 * Telegram Service Metrics
 * Simple in-memory metrics for telegram-service
 */

import { logger } from './logger'

interface MetricCounters {
  mediaDownloads: { success: number; failed: number }
  messagesSent: { success: number; failed: number }
  authAttempts: { success: number; failed: number }
  activeConnections: number
}

const metrics: MetricCounters = {
  mediaDownloads: { success: 0, failed: 0 },
  messagesSent: { success: 0, failed: 0 },
  authAttempts: { success: 0, failed: 0 },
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

export function setActiveConnections(count: number) {
  metrics.activeConnections = count
}

export function setIdleConnections(count: number) {
  // For now, just log - we could track idle connections separately if needed
  logger.debug(`Idle connections set to: ${count}`)
}

export function getMetrics() {
  return { ...metrics }
}

export function resetMetrics() {
  metrics.mediaDownloads = { success: 0, failed: 0 }
  metrics.messagesSent = { success: 0, failed: 0 }
  metrics.authAttempts = { success: 0, failed: 0 }
  metrics.activeConnections = 0
}

logger.info('Telegram service metrics initialized')
