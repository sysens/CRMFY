'use client'

import React from 'react'
import { Briefcase, Target } from 'lucide-react'
import {
  StatCard,
  SimpleStatCard,
  UnsortedLeadsCard
} from '@/components/DashboardWidgets'
import { DashboardStatsResponse, PERIOD_LABEL_MAP } from './types'

interface DashboardStatsRowProps {
  stats: DashboardStatsResponse | null
  period: string
  navigateToDeals: (filters: Record<string, string>) => void
}

export function DashboardStatsRow({ stats, period, navigateToDeals }: DashboardStatsRowProps) {
  const totalDealsValue = stats?.totalOpenValueCents ?? 0
  const totalDealsCount = stats?.totalOpenCount ?? 0

  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-2">
      <StatCard
        title="MUVAFFAQIYATLI ARIZALAR"
        value={`$${(stats?.wonValueCents ? stats.wonValueCents / 100 : 0).toLocaleString()}`}
        trendValue={stats?.wonValueTrend}
        trendPeriod={PERIOD_LABEL_MAP[period]}
        textColor="text-green-500"
        subtextLineColor="bg-green-500/30"
        onClick={() => navigateToDeals({ showClosed: 'true' })}
      />
      <StatCard
        title="YANGI ARIZALAR"
        value={totalDealsCount.toLocaleString()}
        subtitle={`$${(totalDealsValue / 100).toLocaleString()}`}
        trendValue={stats?.totalOpenCountTrend}
        trendPeriod={PERIOD_LABEL_MAP[period]}
        textColor="text-primary"
        subtextLineColor="bg-primary/20"
        onClick={() => navigateToDeals({})}
      />
      <UnsortedLeadsCard
        count={stats?.unsortedCount || 0}
        onClick={() => navigateToDeals({ isUnsorted: 'true' })}
      />
      <SimpleStatCard
        title="QABUL DARAJASI"
        value={`${Math.round(stats?.winRate || 0)}%`}
        icon={Target}
      />
    </div>
  )
}
