/**
 * Telegram Metrics - Prometheus integration
 * 
 * Tracks:
 * - Message send/receive counts
 * - Media download counts
 * - Auth success/failure rates
 * - Response times
 * - Active connections
 */

import { logger } from "./logger"

interface Histogram {
  sum: number
  count: number
  buckets: Map<number, number>
}

class TelegramMetrics {
  private counters: Map<string, Map<string, number>> = new Map()
  private histograms: Map<string, Map<string, Histogram>> = new Map()
  private gauges: Map<string, Map<string, number>> = new Map()
  private metricTouchedAt: Map<string, number> = new Map()
  private cleanupInterval: NodeJS.Timeout | null = null

  private readonly METRIC_TTL_MS = 24 * 60 * 60 * 1000
  private readonly METRIC_CLEANUP_INTERVAL_MS = 10 * 60 * 1000
  private readonly MAX_METRIC_KEYS = 5000

  constructor() {
    this.cleanupInterval = setInterval(() => this.cleanupStale(), this.METRIC_CLEANUP_INTERVAL_MS)
    this.cleanupInterval.unref?.()
  }

  // Counter: Increment only
  incrementCounter(name: string, labels: Record<string, string> = {}, value: number = 1) {
    const safeName = this.sanitizeMetricName(name)
    const key = this.getLabelKey(labels)
    
    if (!this.counters.has(safeName)) {
      this.counters.set(safeName, new Map())
    }
    
    const counter = this.counters.get(safeName)!
    const current = counter.get(key) || 0
    counter.set(key, current + value)
    this.touchMetric(safeName, key)
  }

  // Gauge: Set to specific value
  setGauge(name: string, value: number, labels: Record<string, string> = {}) {
    const safeName = this.sanitizeMetricName(name)
    const key = this.getLabelKey(labels)
    
    if (!this.gauges.has(safeName)) {
      this.gauges.set(safeName, new Map())
    }
    
    this.gauges.get(safeName)!.set(key, value)
    this.touchMetric(safeName, key)
  }

  // Histogram: Track distribution of values
  observeHistogram(name: string, value: number, labels: Record<string, string> = {}) {
    const safeName = this.sanitizeMetricName(name)
    const key = this.getLabelKey(labels)
    
    if (!this.histograms.has(safeName)) {
      this.histograms.set(safeName, new Map())
    }
    
    const histograms = this.histograms.get(safeName)!
    let histogram = histograms.get(key)
    
    if (!histogram) {
      histogram = {
        sum: 0,
        count: 0,
        buckets: new Map([
          [0.005, 0], [0.01, 0], [0.025, 0], [0.05, 0],
          [0.1, 0], [0.25, 0], [0.5, 0], [1, 0],
          [2.5, 0], [5, 0], [10, 0], [Infinity, 0]
        ])
      }
      histograms.set(key, histogram)
    }
    
    histogram.sum += value
    histogram.count++
    
    // Update buckets
    for (const [bucket] of histogram.buckets) {
      if (value <= bucket) {
        histogram.buckets.set(bucket, (histogram.buckets.get(bucket) || 0) + 1)
      }
    }
    this.touchMetric(safeName, key)
  }

  // Get metrics in Prometheus format
  getMetrics(): string {
    const lines: string[] = []
    
    // Counters
    for (const [name, labelMap] of this.counters) {
      lines.push(`# HELP ${name} Total count`)
      lines.push(`# TYPE ${name} counter`)
      for (const [labels, value] of labelMap) {
        lines.push(`${name}${labels} ${value}`)
      }
    }
    
    // Gauges
    for (const [name, labelMap] of this.gauges) {
      lines.push(`# HELP ${name} Current value`)
      lines.push(`# TYPE ${name} gauge`)
      for (const [labels, value] of labelMap) {
        lines.push(`${name}${labels} ${value}`)
      }
    }
    
    // Histograms
    for (const [name, labelMap] of this.histograms) {
      lines.push(`# HELP ${name} Response time distribution`)
      lines.push(`# TYPE ${name} histogram`)
      
      for (const [labels, histogram] of labelMap) {
        // Buckets
        for (const [bucket, count] of histogram.buckets) {
          const bucketLabel = bucket === Infinity ? '+Inf' : bucket.toString()
          lines.push(`${name}_bucket${this.addLabel(labels, 'le', bucketLabel)} ${count}`)
        }
        
        // Sum and count
        lines.push(`${name}_sum${labels} ${histogram.sum}`)
        lines.push(`${name}_count${labels} ${histogram.count}`)
      }
    }
    
    return lines.join('\n')
  }

  // Get metrics as JSON (for debugging)
  getMetricsJSON() {
    return {
      counters: Object.fromEntries(
        Array.from(this.counters.entries()).map(([name, map]) => [
          name,
          Object.fromEntries(map)
        ])
      ),
      gauges: Object.fromEntries(
        Array.from(this.gauges.entries()).map(([name, map]) => [
          name,
          Object.fromEntries(map)
        ])
      ),
      histograms: Object.fromEntries(
        Array.from(this.histograms.entries()).map(([name, map]) => [
          name,
          Object.fromEntries(
            Array.from(map.entries()).map(([key, hist]) => [
              key,
              {
                sum: hist.sum,
                count: hist.count,
                avg: hist.count > 0 ? hist.sum / hist.count : 0,
                buckets: Object.fromEntries(hist.buckets)
              }
            ])
          )
        ])
      )
    }
  }

  // Reset all metrics (for testing)
  reset() {
    this.counters.clear()
    this.gauges.clear()
    this.histograms.clear()
    this.metricTouchedAt.clear()
  }

  private getLabelKey(labels: Record<string, string>): string {
    const safeLabels = this.sanitizeLabels(labels)
    if (Object.keys(safeLabels).length === 0) return '{}'
    
    const sorted = Object.entries(safeLabels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(',')
    
    return `{${sorted}}`
  }

  private addLabel(existingLabels: string, key: string, value: string): string {
    if (existingLabels === '{}') {
      return `{${this.sanitizeLabelKey(key)}="${this.sanitizeLabelValue(value)}"}`
    }
    
    // Remove closing brace, add new label, add closing brace
    return (
      existingLabels.slice(0, -1) +
      `,${this.sanitizeLabelKey(key)}="${this.sanitizeLabelValue(value)}"}`
    )
  }

  private sanitizeMetricName(name: string): string {
    return name.replace(/[^a-zA-Z0-9_]/g, '_')
  }

  private sanitizeLabelKey(key: string): string {
    return key.replace(/[^a-zA-Z0-9_]/g, '_')
  }

  private sanitizeLabelValue(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  }

  private sanitizeLabels(labels: Record<string, string>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(labels).map(([k, v]) => [this.sanitizeLabelKey(k), this.sanitizeLabelValue(v)])
    )
  }

  private touchMetric(name: string, labelKey: string) {
    const key = `${name}|${labelKey}`
    this.metricTouchedAt.set(key, Date.now())
    if (this.metricTouchedAt.size > this.MAX_METRIC_KEYS) {
      this.cleanupStale(true)
    }
  }

  private cleanupStale(force: boolean = false) {
    const now = Date.now()
    for (const [key, touchedAt] of this.metricTouchedAt.entries()) {
      if (force || now - touchedAt > this.METRIC_TTL_MS) {
        this.metricTouchedAt.delete(key)
        const [name, labelKey] = key.split('|')
        this.counters.get(name)?.delete(labelKey)
        this.gauges.get(name)?.delete(labelKey)
        this.histograms.get(name)?.delete(labelKey)
      }
    }
    if (this.metricTouchedAt.size > this.MAX_METRIC_KEYS) {
      const entries = Array.from(this.metricTouchedAt.entries()).sort((a, b) => a[1] - b[1])
      const toRemove = this.metricTouchedAt.size - this.MAX_METRIC_KEYS
      for (let i = 0; i < toRemove; i++) {
        const key = entries[i]?.[0]
        if (key) {
          this.metricTouchedAt.delete(key)
          const [name, labelKey] = key.split('|')
          this.counters.get(name)?.delete(labelKey)
          this.gauges.get(name)?.delete(labelKey)
          this.histograms.get(name)?.delete(labelKey)
        }
      }
    }
  }
}

// Singleton instance
export const telegramMetrics = new TelegramMetrics()

// Convenience functions
export function trackMessageSent(workspaceId: string, success: boolean) {
  telegramMetrics.incrementCounter('telegram_messages_sent_total', {
    workspace_id: workspaceId,
    status: success ? 'success' : 'failed'
  })
}

export function trackMessageReceived(workspaceId: string) {
  telegramMetrics.incrementCounter('telegram_messages_received_total', {
    workspace_id: workspaceId
  })
}

export function trackMediaDownload(workspaceId: string, success: boolean, sizeBytes?: number) {
  telegramMetrics.incrementCounter('telegram_media_downloads_total', {
    workspace_id: workspaceId,
    status: success ? 'success' : 'failed'
  })
  
  if (success && sizeBytes) {
    telegramMetrics.incrementCounter('telegram_media_bytes_total', {
      workspace_id: workspaceId
    }, sizeBytes)
  }
}

export function trackAuthAttempt(success: boolean, method: 'code' | '2fa') {
  telegramMetrics.incrementCounter('telegram_auth_attempts_total', {
    status: success ? 'success' : 'failed',
    method
  })
}

export function trackResponseTime(operation: string, durationSeconds: number, success: boolean) {
  telegramMetrics.observeHistogram('telegram_operation_duration_seconds', durationSeconds, {
    operation,
    status: success ? 'success' : 'failed'
  })
}

export function setActiveConnections(count: number) {
  telegramMetrics.setGauge('telegram_active_connections', count)
}

export function setIdleConnections(count: number) {
  telegramMetrics.setGauge('telegram_idle_connections', count)
}

// Middleware for tracking request duration
export function withMetrics<T>(
  operation: string,
  fn: () => Promise<T>
): Promise<T> {
  const start = Date.now()
  
  return fn()
    .then((result) => {
      const duration = (Date.now() - start) / 1000
      trackResponseTime(operation, duration, true)
      return result
    })
    .catch((error: unknown) => {
      const duration = (Date.now() - start) / 1000
      trackResponseTime(operation, duration, false)
      throw error
    })
}

// Export metrics endpoint handler
export function getMetricsHandler() {
  return telegramMetrics.getMetrics()
}

export function getMetricsJSONHandler() {
  return telegramMetrics.getMetricsJSON()
}

logger.info('Telegram metrics initialized')
