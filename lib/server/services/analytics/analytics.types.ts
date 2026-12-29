/**
 * Analytics Service Types
 * 
 * Bu modul analytics uchun barcha type'larni o'z ichiga oladi:
 * - Funnel analytics
 * - Manager efficiency
 * - Sales forecasting
 */

export interface FunnelStage {
  id: string
  name: string
  count: number
  conversion: number
}

export interface FunnelPipeline {
  id: string
  name: string
  stages: FunnelStage[]
}

export interface ManagerEfficiency {
  id: string
  name: string
  totalDeals: number
  wonDeals: number
  winRate: number
  totalRevenue: number
}

export interface SalesForecast {
  openDealsCount: number
  weightedRevenue: number
  potentialRevenue: number
}

export interface AnalyticsResult {
  funnel: FunnelPipeline[]
  efficiency: ManagerEfficiency[]
  forecast: SalesForecast
  /** Pul summalari shu valyutadagi (workspace asosiy valyutasi) bitimlardan jamlangan. */
  currency: string
}

export interface SalesVelocityResult {
  avgDealValue: number
  avgSalesCycle: number
  winRate: number
  velocity: number
  trends: {
    period: string
    deals: number
    revenue: number
    avgCycle: number
  }[]
  currency?: string
}

export interface ROIMetrics {
  totalInvestment: number
  totalRevenue: number
  roi: number
  bySource: {
    sourceId: string
    sourceName: string
    investment: number
    revenue: number
    roi: number
    dealCount: number
  }[]
  currency?: string
}

/**
 * Stage probability map for sales forecasting
 * Default probabilities based on common CRM patterns
 */
export const DEFAULT_STAGE_PROBABILITIES: Record<string, number> = {
  "New": 10,
  "Contacted": 20,
  "Qualified": 40,
  "Proposal": 60,
  "Negotiation": 80,
  "Closed Won": 100,
  "Closed Lost": 0,
}
