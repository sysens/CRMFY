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
    <div className="bg-card border-b border-border px-6 py-3 flex flex-wrap items-center gap-8 text-sm">
      <div className="flex">
        <span className="text-muted-foreground text-xs font-medium mr-2.5">{TEXT_DEALS_IN_PROGRESS}</span>
        <span className="text-primary font-bold text-lg leading-none">{dealsCount}</span>
      </div>
      <div className="flex" title={TEXT_OVERDUE_TOOLTIP}>
        <span className="text-muted-foreground text-xs font-medium mr-2.5">{TEXT_OVERDUE_LABEL}</span>
        <span className="text-destructive font-bold text-lg leading-none">{overdueCount}</span>
      </div>
      <div className="flex flex-col ml-auto text-right">
        <span className="text-muted-foreground text-xs font-medium">{TEXT_DEAL_VALUE_LABEL}</span>
        <span className="text-foreground font-bold text-lg leading-none">
          {dealsCount} {TEXT_DEALS_COUNT_SUFFIX} <span className="text-foreground font-bold">{formatCurrency(totalValue)}</span>
        </span>
      </div>
    </div>
  )
}
