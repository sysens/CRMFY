/**
 * Telegram Metrics - Prometheus integration
 * 
 * Tracks:
 * - Message send/receive counts
 * - Media download counts
 * - Auth success/failure rates
 * - Response times
 *
 * The worker sends and receives, the web process serves the endpoint: the numbers live in Redis.
 */

import { logger } from "./logger"
import { redis } from "./redis"
import { withTelegramPrefix } from "./telegram/config/channels"

interface Histogram {
  sum: number
  count: number
  buckets: Map<number, number>
}

/** Hash of "<counter|sum|count|bucket limit>|<metric name>|<labels>" -> number */
const METRICS_KEY = withTelegramPrefix("telegram:metrics")
const HISTOGRAM_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, Infinity]
const ADD_SCRIPT =
  "for i = 1, #ARGV, 2 do redis.call('hincrbyfloat', KEYS[1], ARGV[i], ARGV[i + 1]) end"
const READ_SCRIPT = "return redis.call('hgetall', KEYS[1])"

class TelegramMetrics {
  // Counter: Increment only
  incrementCounter(name: string, labels: Record<string, string> = {}, value: number = 1) {
    void this.add([[`counter|${this.getSeriesKey(name, labels)}`, value]])
  }

  // Histogram: Track distribution of values
  observeHistogram(name: string, value: number, labels: Record<string, string> = {}) {
    const series = this.getSeriesKey(name, labels)
    void this.add([
      [`sum|${series}`, value],
      [`count|${series}`, 1],
      ...HISTOGRAM_BUCKETS.filter((bucket) => value <= bucket).map(
        (bucket): [string, number] => [`${bucket}|${series}`, 1]
      ),
    ])
  }

  private async add(increments: Array<[field: string, value: number]>) {
    try {
      await redis.eval(ADD_SCRIPT, [METRICS_KEY], increments.flat().map(String))
    } catch (error) {
      logger.warn({ err: error }, 'Telegram metrics were not saved')
    }
  }

  private async load() {
    const counters = new Map<string, Map<string, number>>()
    const histograms = new Map<string, Map<string, Histogram>>()
    const entries = (await redis.eval(READ_SCRIPT, [METRICS_KEY], [])) as string[]

    for (let i = 0; i < entries.length; i += 2) {
      const [kind, name, labels] = entries[i].split('|')
      const value = Number(entries[i + 1])

      if (kind === 'counter') {
        const series = counters.get(name) ?? new Map<string, number>()
        counters.set(name, series.set(labels, value))
        continue
      }

      const series = histograms.get(name) ?? new Map<string, Histogram>()
      const histogram: Histogram = series.get(labels) ?? {
        sum: 0,
        count: 0,
        buckets: new Map(HISTOGRAM_BUCKETS.map((bucket): [number, number] => [bucket, 0])),
      }
      if (kind === 'sum' || kind === 'count') histogram[kind] = value
      else histogram.buckets.set(Number(kind), value)
      histograms.set(name, series.set(labels, histogram))
    }

    return { counters, histograms }
  }

  // Get metrics in Prometheus format
  async getMetrics(): Promise<string> {
    const { counters, histograms } = await this.load()
    const lines: string[] = []

    // Counters
    for (const [name, labelMap] of counters) {
      lines.push(`# HELP ${name} Total count`)
      lines.push(`# TYPE ${name} counter`)
      for (const [labels, value] of labelMap) {
        lines.push(`${name}${labels} ${value}`)
      }
    }
    
    // Histograms
    for (const [name, labelMap] of histograms) {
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
  async getMetricsJSON() {
    const { counters, histograms } = await this.load()
    return {
      counters: Object.fromEntries(
        Array.from(counters.entries()).map(([name, map]) => [
          name,
          Object.fromEntries(map)
        ])
      ),
      histograms: Object.fromEntries(
        Array.from(histograms.entries()).map(([name, map]) => [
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

  private getSeriesKey(name: string, labels: Record<string, string>): string {
    return `${this.sanitizeMetricName(name)}|${this.getLabelKey(labels)}`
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
