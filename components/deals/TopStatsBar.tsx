'use client'

import React from 'react'

interface TopStatsBarProps {
  dealsCount: number
  overdueCount: number
  totalValue: number
  currency?: string
}

export function TopStatsBar({ dealsCount, overdueCount, totalValue, currency = 'USD' }: TopStatsBarProps) {
  const formatCurrency = (cents: number) => {
    return new Intl.NumberFormat('us-US', {
      style: 'currency',
      currency: currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(cents / 100)
  }
  
  return (
    <div className="bg-card border-b border-border px-6 py-3 flex flex-wrap items-center gap-8 text-sm">
      <div className="flex">
        <span className="text-muted-foreground text-xs font-medium mr-2.5">Jarayondagi bitimlar:</span>
        <span className="text-primary font-bold text-lg leading-none">{dealsCount}</span>
      </div>
      <div className="flex" title="Muddati o'tgan vazifasi bor bitimlar">
        <span className="text-muted-foreground text-xs font-medium mr-2.5">Muddati o'tgan:</span>
        <span className="text-destructive font-bold text-lg leading-none">{overdueCount}</span>
      </div>
      <div className="flex flex-col ml-auto text-right">
        <span className="text-muted-foreground text-xs font-medium">Bitim qiymati</span>
        <span className="text-foreground font-bold text-lg leading-none">
          {dealsCount} ta bitim: <span className="text-foreground font-bold">{formatCurrency(totalValue)}</span>
        </span>
      </div>
    </div>
  )
}
