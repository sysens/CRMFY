'use client'

import { CheckCircle2, Clock3, FilePlus2, Target } from 'lucide-react'
import { DashboardStatsResponse, PERIOD_LABEL_MAP } from './types'
import { DashboardMetricCarousel, type DashboardMetricCard } from './DashboardMetricCarousel'
import { DashboardSalaryCard } from './DashboardSalaryCard'
import { DashboardWorkloadCard } from './DashboardWorkloadCard'

interface DashboardStatsRowProps {
  stats: DashboardStatsResponse | null
  period: string
  userDisplayName: string
  navigateToDeals: (filters: Record<string, string>) => void
}

export function DashboardStatsRow({ stats, period, userDisplayName, navigateToDeals }: DashboardStatsRowProps) {
  const totalDealsValue = stats?.totalOpenValueCents ?? 0
  const totalDealsCount = stats?.totalOpenCount ?? 0
  const wonDealsCount = stats?.wonCount ?? 0
  const wonDealsValue = stats?.wonValueCents ?? 0
  const periodLabel = PERIOD_LABEL_MAP[period] ?? ''
  const avgDealDurationDays = stats?.avgDealDurationDays ?? 0

  const cards: DashboardMetricCard[] = [
    {
      id: 'successful_applications',
      title: 'Muvaffaqiyatli arizalar',
      value: wonDealsCount.toLocaleString(),
      subtitle: formatCurrencyFromCents(wonDealsValue),
      detail: formatTrendDetail(stats?.wonCountTrend, periodLabel),
      colorClassName: 'bg-[#10B981]',
      icon: CheckCircle2,
      onOpen: () => navigateToDeals({ showClosed: 'true', status: 'won', dateField: 'closedAt' }),
    },
    {
      id: 'new_applications',
      title: 'Yangi arizalar',
      value: totalDealsCount.toLocaleString(),
      subtitle: formatCurrencyFromCents(totalDealsValue),
      detail: formatTrendDetail(stats?.totalOpenCountTrend, periodLabel),
      colorClassName: 'bg-[#2B7FFF]',
      icon: FilePlus2,
      onOpen: () => navigateToDeals({ showClosed: 'false', dateField: 'createdAt' }),
    },
    {
      id: 'acceptance_rate',
      title: 'Qabul darajasi',
      value: `${Math.round(stats?.winRate ?? 0)}%`,
      detail: 'Muvaffaqiyatli yopilgan arizalarning umumiy arizalarga nisbati.',
      colorClassName: 'bg-[#00B8DB]',
      icon: Target,
    },
    {
      id: 'average_deal_duration',
      title: "O'rtacha bitim muddati",
      value: `${avgDealDurationDays.toFixed(1)} kun`,
      detail: "Bitim yaratilganidan muvaffaqiyatli yopilguniga qadar o'tgan o'rtacha vaqt.",
      colorClassName: '',
      icon: Clock3,
      variant: 'glass',
    },
  ]

  return (
    <div className="flex w-full flex-col gap-3 xl:flex-row xl:items-start">
      <DashboardMetricCarousel cards={cards} />
      <div className="min-w-0 flex-1">
        <DashboardWorkloadCard tasks={stats?.tasks ?? null} />
      </div>
      <DashboardSalaryCard userDisplayName={userDisplayName} />
    </div>
  )
}

function formatCurrencyFromCents(cents: number) {
  return `$${(cents / 100).toLocaleString()}`
}

function formatTrendDetail(trend: number | undefined, periodLabel: string) {
  const roundedTrend = Math.round(trend ?? 0)
  const trendPrefix = roundedTrend > 0 ? '+' : ''
  const normalizedPeriod = periodLabel ? ` ${periodLabel}` : ''

  return `${trendPrefix}${roundedTrend}%${normalizedPeriod}`
}
