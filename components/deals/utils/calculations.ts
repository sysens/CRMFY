/**
 * Calculation Utilities
 * 
 * Hisoblash uchun utility functions
 */

import type { DealColumn, Deal } from '../types'

/**
 * Calculate total value of deals in a column
 */
export function calcColumnTotal(col: DealColumn): number {
  return col.deals.reduce((sum: number, d: Deal) => sum + (d.value || 0), 0)
}

/**
 * Calculate total deals count across columns
 */
export function calcTotalDealsCount(columns: DealColumn[]): number {
  return columns.reduce((sum, col) => sum + col.deals.length, 0)
}

/**
 * Calculate overdue deals count
 */
export function calcOverdueCount(columns: DealColumn[]): number {
  return columns.reduce(
    (sum, col) => sum + col.deals.filter((d: Deal) => (d.overdueTaskCount || 0) > 0).length,
    0
  )
}

/**
 * Calculate total value across all columns
 */
export function calcTotalValue(columns: DealColumn[]): number {
  return columns.reduce((sum, col) => sum + calcColumnTotal(col), 0)
}
