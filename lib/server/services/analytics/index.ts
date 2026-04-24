/**
 * Analytics Service Module
 * Exports all analytics-related types and services
 */

export { analyticsService, AnalyticsService } from "./analytics.service"
export { analyticsApiService, AnalyticsApiService } from "./analytics-api.service"
export type {
  AnalyticsResult,
  FunnelPipeline,
  FunnelStage,
  ManagerEfficiency,
  SalesForecast,
  SalesVelocityResult,
  ROIMetrics,
} from "./analytics.types"
export { DEFAULT_STAGE_PROBABILITIES } from "./analytics.types"
