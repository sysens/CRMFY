'use client'

import React from 'react'
import { formatCurrencyValue } from '@/lib/currency'
import {
  TEXT_DEALS_IN_PROGRESS,
  TEXT_OVERDUE_LABEL,
  TEXT_OVERDUE_TOOLTIP,
  TEXT_DEAL_VALUE_LABEL,
  TEXT_DEALS_COUNT_SUFFIX,
} from './constants'

interface TopStatsBarProps {
  dealsCount: number
  overdueCount: number
  totalValue: number
  currency?: string
}

export function TopStatsBar({ dealsCount, overdueCount, totalValue, currency = 'USD' }: TopStatsBarProps) {
  const formatCurrency = (cents: number) => {
    return formatCurrencyValue(cents / 100, currency, {
      locale: 'en-US',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })
  }
  
  return (
    <div className="border-b border-border/60 bg-neutral-50/70 dark:bg-neutral-900/60 px-4 py-4 md:px-5">
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-950/80 px-4 py-3 shadow-xs">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
            {TEXT_DEALS_IN_PROGRESS}
          </span>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            {dealsCount}
          </div>
        </div>

        <div
          className="rounded-xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-950/80 px-4 py-3 shadow-xs"
          title={TEXT_OVERDUE_TOOLTIP}
        >
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
            {TEXT_OVERDUE_LABEL}
          </span>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-destructive">
            {overdueCount}
          </div>
        </div>

        <div className="rounded-xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-950/80 px-4 py-3 shadow-xs md:text-right">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
            {TEXT_DEAL_VALUE_LABEL}
          </span>
          <div className="mt-2 flex flex-col gap-1 md:items-end">
            <span className="text-sm text-neutral-500 dark:text-neutral-400">
              {dealsCount} {TEXT_DEALS_COUNT_SUFFIX}
            </span>
            <span className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              {formatCurrency(totalValue)}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
