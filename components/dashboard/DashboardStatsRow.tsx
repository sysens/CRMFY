'use client'

import React from 'react'
import { Target } from 'lucide-react'
import { StatCard, SimpleStatCard } from '@/components/DashboardWidgets'
import { DashboardStatsResponse, PERIOD_LABEL_MAP } from './types'

interface DashboardStatsRowProps {
  stats: DashboardStatsResponse | null
  period: string
  navigateToDeals: (filters: Record<string, string>) => void
}

export function DashboardStatsRow({ stats, period, navigateToDeals }: DashboardStatsRowProps) {
  const totalDealsValue = stats?.totalOpenValueCents ?? 0
  const totalDealsCount = stats?.totalOpenCount ?? 0
  const wonDealsCount = stats?.wonCount ?? 0
  const wonDealsValue = stats?.wonValueCents ?? 0

  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-2">
      <StatCard
        title="MUVAFFAQIYATLI ARIZALAR"
        value={wonDealsCount.toLocaleString()}
        subtitle={`$${(wonDealsValue / 100).toLocaleString()}`}
        trendValue={stats?.wonCountTrend}
        trendPeriod={PERIOD_LABEL_MAP[period]}
        textColor="text-green-500"
        subtextLineColor="bg-green-500/30"
        onClick={() => navigateToDeals({ showClosed: 'true', status: 'won', dateField: 'closedAt' })}
      />
      <StatCard
        title="YANGI ARIZALAR"
        value={totalDealsCount.toLocaleString()}
        subtitle={`$${(totalDealsValue / 100).toLocaleString()}`}
        trendValue={stats?.totalOpenCountTrend}
        trendPeriod={PERIOD_LABEL_MAP[period]}
        textColor="text-primary"
        subtextLineColor="bg-primary/20"
        onClick={() => navigateToDeals({ showClosed: 'false', dateField: 'createdAt' })}
      />
      <SimpleStatCard
        title="QABUL DARAJASI"
        value={`${Math.round(stats?.winRate || 0)}%`}
        icon={Target}
      />
    </div>
  )
}
