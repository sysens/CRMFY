'use client'

import { CheckCircle2, Clock3, FilePlus2, Target } from 'lucide-react'
import { DashboardStatsResponse, PERIOD_LABEL_MAP } from './types'
import { DashboardMetricCarousel, type DashboardMetricCard } from './DashboardMetricCarousel'
import { DashboardSalaryCard } from './DashboardSalaryCard'
import { DashboardWorkloadCard } from './DashboardWorkloadCard'
import { formatMoneyFromCents, formatOtherCurrencyNote, useDashboardCurrency } from './dashboard-currency'

interface DashboardStatsRowProps {
  stats: DashboardStatsResponse | null
  period: string
  userDisplayName: string
  navigateToDeals?: (filters: Record<string, string>) => void
}

export function DashboardStatsRow({ stats, period, userDisplayName, navigateToDeals }: DashboardStatsRowProps) {
  const createdDealsValue = stats?.createdValueCents ?? 0
  const createdDealsCount = stats?.createdCount ?? 0
  const wonDealsCount = stats?.wonCount ?? 0
  const wonDealsValue = stats?.wonValueCents ?? 0
  const periodLabel = PERIOD_LABEL_MAP[period] ?? ''
  const avgDealDurationDays = stats?.avgDealDurationDays ?? 0
  const currency = useDashboardCurrency(stats?.currency)

  // Kartalar id'lari o'zgarmaydi (foydalanuvchi sozlamalarida saqlanishi mumkin)
  const cards: DashboardMetricCard[] = [
    {
      id: 'successful_applications',
      title: 'Yutilgan bitimlar',
      value: wonDealsCount.toLocaleString(),
      subtitle: formatMoneyFromCents(wonDealsValue, currency),
      detail: withNote(formatTrendDetail(stats?.wonCountTrend, periodLabel), formatOtherCurrencyNote(stats?.otherCurrencyWonCount)),
      colorClassName: 'bg-[#10B981]',
      icon: CheckCircle2,
      onOpen: navigateToDeals && (() => navigateToDeals({ showClosed: 'true', status: 'won', dateField: 'closedAt' })),
    },
    {
      id: 'new_applications',
      title: 'Yangi bitimlar',
      value: createdDealsCount.toLocaleString(),
      subtitle: formatMoneyFromCents(createdDealsValue, currency),
      detail: withNote(formatTrendDetail(stats?.createdCountTrend, periodLabel), formatOtherCurrencyNote(stats?.otherCurrencyCreatedCount)),
      colorClassName: 'bg-[#2B7FFF]',
      icon: FilePlus2,
      onOpen: navigateToDeals && (() => navigateToDeals({ showClosed: 'true', dateField: 'createdAt' })),
    },
    {
      id: 'acceptance_rate',
      title: 'Konversiya',
      value: `${Math.round(stats?.winRate ?? 0)}%`,
      detail: 'Yutilgan bitimlarning yopilgan (yutilgan va yutqazilgan) bitimlarga nisbati.',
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

function withNote(detail: string, note: string | null) {
  return note ? `${detail} · ${note}` : detail
}

function formatTrendDetail(trend: number | undefined, periodLabel: string) {
  const roundedTrend = Math.round(trend ?? 0)
  const trendPrefix = roundedTrend > 0 ? '+' : ''
  const normalizedPeriod = periodLabel ? ` ${periodLabel}` : ''

  return `${trendPrefix}${roundedTrend}%${normalizedPeriod}`
}
