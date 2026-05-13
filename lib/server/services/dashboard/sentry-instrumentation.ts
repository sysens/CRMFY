import * as Sentry from "@sentry/nextjs"

import { isSentryEnabledForCurrentRuntime } from "@/lib/shared/sentry-runtime"

interface DashboardSpanAttributes {
  readonly [key: string]: string | number | boolean | undefined
  "crmfy.dashboard.workspace_id": string
  "crmfy.dashboard.period": string
  "crmfy.dashboard.pipeline_id": string
  "crmfy.dashboard.branch_id": string
  "crmfy.dashboard.scope": "all" | "own"
}

interface DashboardLatencyMeasurements {
  totalMs: number
  primaryQueriesMs: number
  secondaryQueriesMs: number
  forecastAndTargetMs: number
}

export function buildDashboardSpanAttributes(filters: {
  workspaceId: string
  period: string
  pipelineIdFilter?: string
  branchIdFilter?: string
  canViewAllDeals: boolean
}): DashboardSpanAttributes {
  return {
    "crmfy.dashboard.workspace_id": filters.workspaceId,
    "crmfy.dashboard.period": filters.period,
    "crmfy.dashboard.pipeline_id": filters.pipelineIdFilter || "all",
    "crmfy.dashboard.branch_id": filters.branchIdFilter || "all",
    "crmfy.dashboard.scope": filters.canViewAllDeals ? "all" : "own",
  }
}

export async function runDashboardSpan<T>(
  name: string,
  attributes: DashboardSpanAttributes,
  callback: () => Promise<T>
): Promise<T> {
  if (!isSentryEnabledForCurrentRuntime()) {
    return callback()
  }

  return Sentry.startSpan(
    {
      name,
      op: "dashboard.stats",
      attributes,
    },
    callback
  )
}

export function recordDashboardLatencyMeasurements(measurements: DashboardLatencyMeasurements): void {
  if (!isSentryEnabledForCurrentRuntime()) {
    return
  }

  Sentry.setMeasurement("dashboard.total_ms", measurements.totalMs, "millisecond")
  Sentry.setMeasurement("dashboard.primary_queries_ms", measurements.primaryQueriesMs, "millisecond")
  Sentry.setMeasurement("dashboard.secondary_queries_ms", measurements.secondaryQueriesMs, "millisecond")
  Sentry.setMeasurement("dashboard.forecast_target_ms", measurements.forecastAndTargetMs, "millisecond")
}
