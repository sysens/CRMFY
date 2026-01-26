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

interface MetricValue {
  value: number
  labels?: Record<string, string>
  timestamp: number
}

interface Histogram {
  sum: number
  count: number
  buckets: Map<number, number>
}

class TelegramMetrics {
  private counters: Map<string, Map<string, number>> = new Map()
  private histograms: Map<string, Map<string, Histogram>> = new Map()
  private gauges: Map<string, Map<string, number>> = new Map()

  // Counter: Increment only
  incrementCounter(name: string, labels: Record<string, string> = {}, value: number = 1) {
    const key = this.getLabelKey(labels)
    
    if (!this.counters.has(name)) {
      this.counters.set(name, new Map())
    }
    
    const counter = this.counters.get(name)!
    const current = counter.get(key) || 0
    counter.set(key, current + value)
  }

  // Gauge: Set to specific value
  setGauge(name: string, value: number, labels: Record<string, string> = {}) {
    const key = this.getLabelKey(labels)
    
    if (!this.gauges.has(name)) {
      this.gauges.set(name, new Map())
    }
    
    this.gauges.get(name)!.set(key, value)
  }

  // Histogram: Track distribution of values
  observeHistogram(name: string, value: number, labels: Record<string, string> = {}) {
    const key = this.getLabelKey(labels)
    
    if (!this.histograms.has(name)) {
      this.histograms.set(name, new Map())
    }
    
    const histograms = this.histograms.get(name)!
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
    for (const [bucket, _] of histogram.buckets) {
      if (value <= bucket) {
        histogram.buckets.set(bucket, (histogram.buckets.get(bucket) || 0) + 1)
      }
    }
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
  }

  private getLabelKey(labels: Record<string, string>): string {
    if (Object.keys(labels).length === 0) return '{}'
    
    const sorted = Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(',')
    
    return `{${sorted}}`
  }

  private addLabel(existingLabels: string, key: string, value: string): string {
    if (existingLabels === '{}') {
      return `{${key}="${value}"}`
    }
    
    // Remove closing brace, add new label, add closing brace
    return existingLabels.slice(0, -1) + `,${key}="${value}"}`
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
    .catch((error) => {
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
