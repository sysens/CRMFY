'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { CartesianGrid, Line, LineChart, XAxis } from 'recharts'
import { Target } from 'lucide-react'

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { cn } from '@/lib/utils'
import type { TargetStats } from './types'

type RangeId = 'today' | '7d' | '1m' | '3m' | '6m' | '1y' | 'all'

const RANGE_TABS: { id: RangeId; label: string; points: number }[] = [
  { id: 'today', label: 'Bugun', points: 2 },
  { id: '7d', label: '7K', points: 3 },
  { id: '1m', label: '1O', points: 4 },
  { id: '3m', label: '3O', points: 5 },
  { id: '6m', label: '6O', points: 6 },
  { id: '1y', label: '1Y', points: 7 },
  { id: 'all', label: 'Hammasi', points: 8 },
]

const ROW_COLORS = ['#FF7A3F', '#2B7FFF', '#FF3F6C', '#9B5CFF', '#10B981', '#00B8DB']

const chartConfig = {
  actual: { label: 'Haqiqat', color: '#FF7A3F' },
  target: { label: 'Reja', color: 'var(--muted-foreground)' },
} satisfies ChartConfig

export function DashboardSalesTargetCard({ stats }: { stats: TargetStats | null }) {
  const [activeRange, setActiveRange] = useState<RangeId>('1m')
  const targetCents = stats?.targetCents ?? 0
  const actualCents = stats?.actualCents ?? 0
  const chartPoints = RANGE_TABS.find((tab) => tab.id === activeRange)?.points ?? 4
  const sourceChartData = stats?.chartData?.length ? stats.chartData : buildChartData(actualCents, targetCents, chartPoints)
  const visibleSourceChartData = sourceChartData.slice(Math.max(0, sourceChartData.length - chartPoints))
  const chartData = hasActualVariance(visibleSourceChartData)
    ? visibleSourceChartData
    : buildChartData(actualCents, targetCents, chartPoints)

  if (!stats) {
    return (
      <section className="flex h-full min-h-[260px] items-center justify-center rounded-[24px] border border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 p-5 text-center font-mono shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-900/65">
        <div className="space-y-2">
          <Target className="mx-auto h-8 w-8 text-neutral-500 dark:text-neutral-400 opacity-25" />
          <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Savdo rejasi o&apos;rnatilmagan</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Ushbu davr uchun reja topilmadi.</p>
        </div>
      </section>
    )
  }

  const fulfillment = Math.max(0, stats.fulfillment || 0)
  const remainingCents = Math.max(targetCents - actualCents, 0)
  const progressWidth = Math.min(100, fulfillment)

  return (
    <section className="h-full min-h-[280px] overflow-hidden rounded-[24px] border border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 font-mono text-neutral-950 dark:text-neutral-50 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-900/65">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Savdo rejasi</p>
          <p className="mt-0.5 truncate text-[9px] font-bold uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
            Reja / {stats.period}
          </p>
        </div>
        <span className="rounded-full border border-border/70 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
          {Math.round(fulfillment)}%
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_50%] gap-3 border-b border-border/70 p-3">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
            Joriy davrdagi yopilgan savdo
          </p>
          <div className="mt-1.5 flex flex-wrap items-end gap-1.5">
            <p className="max-w-full truncate text-2xl font-black leading-none tracking-tight text-neutral-950 dark:text-neutral-50 sm:text-3xl">
              {formatCurrency(actualCents)}
            </p>
            <p className="max-w-full truncate pb-0.5 text-xs font-bold text-neutral-500 dark:text-neutral-400">/ {formatCurrency(targetCents)}</p>
          </div>
          <p className={cn('mt-1.5 truncate text-xs font-semibold', fulfillment >= 100 ? 'text-[#39D98A]' : 'text-[#FF7A3F]')}>
            {fulfillment >= 100 ? 'Reja bajarildi' : `${formatCurrency(remainingCents)} qoldi`}
          </p>
        </div>

        <ChartContainer config={chartConfig} className="h-20 w-full">
          <LineChart accessibilityLayer data={chartData} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 8" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={4}
              minTickGap={10}
              tickFormatter={(value: string) => formatChartTick(value)}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  labelFormatter={(value) => String(value)}
                  valueFormatter={(value) => formatCurrency(Number(value) * 100)}
                />
              }
            />
            <Line dataKey="target" type="monotone" stroke="var(--color-target)" strokeOpacity={0.45} strokeWidth={2} dot={false} />
            <Line dataKey="actual" type="monotone" stroke="var(--color-actual)" strokeWidth={2.5} dot={false} />
          </LineChart>
        </ChartContainer>
      </div>

      <div className="border-b border-border/70 px-3 py-2.5">
        <AnimatedTabs activeTab={activeRange} onChange={setActiveRange} />
      </div>

      <div className="space-y-2 border-b border-border/70 px-3 py-3">
        <div className="flex items-center justify-between gap-3">
          <p className="truncate text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            Maqsadga {formatCurrency(remainingCents)} qoldi.
          </p>
          <span className="shrink-0 rounded-full border border-border/70 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
            Ko'rish
          </span>
        </div>
        <TargetProgressBar
          performers={stats.performers ?? []}
          targetCents={targetCents}
          progressWidth={progressWidth}
        />
        <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
          <span>{Math.round(fulfillment)}% bajarildi</span>
          <span>Maqsad: {formatCurrency(targetCents)}</span>
        </div>
      </div>

      <div className="px-3 py-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">Xodimlar</p>
            <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
              Reja bajarilishi bo'yicha
            </p>
          </div>
          <span className="rounded-full border border-border/70 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
            Ko'rish
          </span>
        </div>
        {stats.performers?.length ? (
          <div className="overflow-hidden rounded-xl border border-border/70">
            <div className="grid grid-cols-[minmax(0,1fr)_62px_82px] border-b border-border/70 px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
              <span>Ism</span>
              <span>Reja</span>
              <span className="text-right">Summa</span>
            </div>
            <div className="max-h-[288px] overflow-y-auto">
              {stats.performers.map((performer, index) => (
                <PerformerRow key={performer.userId} color={ROW_COLORS[index % ROW_COLORS.length]} performer={performer} />
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400 dark:bg-neutral-950/30">
            Xodimlar bo'yicha savdo topilmadi.
          </div>
        )}
      </div>
    </section>
  )
}

function TargetProgressBar({
  performers,
  progressWidth,
  targetCents,
}: {
  performers: NonNullable<TargetStats['performers']>
  progressWidth: number
  targetCents: number
}) {
  const visiblePerformers = performers.slice(0, ROW_COLORS.length)
  const hasPerformerValue = visiblePerformers.some((performer) => performer.actualCents > 0)

  if (!hasPerformerValue || targetCents <= 0) {
    return (
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200/60 dark:bg-neutral-800/60 dark:bg-neutral-800">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${progressWidth}%` }}
          transition={{ type: 'spring', bounce: 0.15, duration: 0.8 }}
          className="h-full rounded-full bg-[#FF7A3F] shadow-[0_0_16px_rgba(255,122,63,0.35)]"
        />
      </div>
    )
  }

  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-neutral-200/60 dark:bg-neutral-800/60 dark:bg-neutral-800">
      {visiblePerformers.map((performer, index) => {
        const rawWidth = Math.min(100, Math.max(0, (performer.actualCents / targetCents) * 100))
        const visibleWidth = rawWidth > 0 ? Math.max(rawWidth, 1.75) : 0
        const color = ROW_COLORS[index % ROW_COLORS.length]

        return (
          <motion.span
            animate={{ flexBasis: `${visibleWidth}%` }}
            className="h-full shrink-0 shadow-[0_0_14px_currentColor]"
            initial={{ flexBasis: 0 }}
            key={performer.userId}
            style={{ backgroundColor: color, color }}
            title={`${performer.name}: ${Math.round(performer.fulfillment)}%`}
            transition={{ type: 'spring', bounce: 0.15, duration: 0.8, delay: index * 0.04 }}
          />
        )
      })}
    </div>
  )
}

function AnimatedTabs({ activeTab, onChange }: { activeTab: RangeId; onChange: (tab: RangeId) => void }) {
  return (
    <div className="flex w-full gap-1 overflow-x-auto rounded-full border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 p-1 backdrop-blur-xl dark:bg-neutral-950/80">
      {RANGE_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={cn(
            'relative w-full rounded-full px-2 py-1.5 text-[10px] font-black uppercase text-neutral-500 dark:text-neutral-400 outline-orange-500 transition focus-visible:outline-2',
            activeTab !== tab.id && 'bg-neutral-200/60 dark:bg-neutral-800/60 hover:text-neutral-950 dark:hover:text-neutral-50 dark:bg-neutral-800 dark:hover:text-white/70'
          )}
          style={{ WebkitTapHighlightColor: 'transparent' }}
        >
          {activeTab === tab.id ? (
            <motion.span
              layoutId="dashboard-sales-target-tab"
              className="absolute inset-0 z-0 rounded-full bg-[#FF7A3F]/10 ring-1 ring-[#FF7A3F]/30 dark:bg-orange-500/15"
              transition={{ type: 'spring', bounce: 0.2, duration: 0.6 }}
            />
          ) : null}
          <span className={cn('relative z-10', activeTab === tab.id && 'text-[#FF7A3F]')}>{tab.label}</span>
        </button>
      ))}
    </div>
  )
}

function PerformerRow({
  color,
  performer,
}: {
  color: string
  performer: NonNullable<TargetStats['performers']>[number]
}) {
  const fulfillment = Math.min(100, Math.max(0, performer.fulfillment))
  const visibleFulfillment = fulfillment > 0 ? Math.max(fulfillment, 6) : 0
  const initials = performer.name.slice(0, 2).toUpperCase()

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_62px_82px] items-center border-b border-border/70 px-2.5 py-2 last:border-b-0">
      <div className="flex min-w-0 items-center gap-2">
        <span className="h-6 w-1 rounded-full" style={{ backgroundColor: color }} />
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-black text-black" style={{ backgroundColor: color }}>
          {initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">{performer.name}</p>
          <p className="truncate text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
            {performer.roleLabel}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-[11px] font-semibold text-neutral-950 dark:text-neutral-50">{Math.round(performer.fulfillment)}%</p>
        <div
          className="h-1.5 overflow-hidden rounded-full"
          style={{ backgroundColor: `${color}22` }}
        >
          <span
            className="block h-full rounded-full shadow-[0_0_12px_currentColor]"
            style={{ width: `${visibleFulfillment}%`, backgroundColor: color, color }}
          />
        </div>
      </div>
      <div className="text-right">
        <p className="truncate text-xs font-semibold text-[#39D98A]">{formatCurrency(performer.actualCents)}</p>
        <p className="text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
          {Math.round(performer.sharePercent)}% share
        </p>
      </div>
    </div>
  )
}

function buildChartData(actualCents: number, targetCents: number, points: number) {
  const labels = ['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May']
  return Array.from({ length: points }, (_, index) => {
    const ratio = points <= 1 ? 1 : index / (points - 1)
    const curve = ratio * ratio * (3 - 2 * ratio)
    return {
      date: labels[index % labels.length],
      actual: Math.round((actualCents * curve) / 100),
      target: Math.round((targetCents * ratio) / 100),
    }
  })
}

function hasActualVariance(data: { actual: number }[]): boolean {
  if (data.length < 2) return false

  const firstValue = data[0]?.actual ?? 0
  return data.some((point) => point.actual !== firstValue)
}

function formatChartTick(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date)
}

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    currency: 'USD',
    maximumFractionDigits: 0,
    style: 'currency',
  }).format(cents / 100)
}
