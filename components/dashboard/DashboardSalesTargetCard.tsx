'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { motion } from 'framer-motion'
import { CartesianGrid, Line, LineChart, XAxis } from 'recharts'
import { Target } from 'lucide-react'

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { cn } from '@/lib/utils'
import { formatMoneyFromCents, useDashboardCurrency } from './dashboard-currency'
import type { TargetStats } from './types'

const UZ_MONTH_SHORT_LABELS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'] as const

const TARGET_PERIOD_LABELS: Record<string, string> = {
  monthly: 'Oylik',
  quarterly: 'Choraklik',
  yearly: 'Yillik',
  custom: 'Boshqa davr',
}

const ROW_COLORS = ['#FF7A3F', '#2B7FFF', '#FF3F6C', '#9B5CFF', '#10B981', '#00B8DB']

const chartConfig = {
  actual: { label: 'Haqiqat', color: '#FF7A3F' },
  target: { label: 'Reja', color: 'var(--muted-foreground)' },
} satisfies ChartConfig

const fetchPermissions = async (url: string): Promise<{ permissions?: Record<string, Record<string, boolean>> }> => {
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) throw new Error('Not ok')
  return res.json()
}

/** Rejani workspace:manage (settings:edit) huquqi bor xodim o'rnatadi — havola faqat unga ko'rinadi. */
function SetTargetLink() {
  const { data } = useSWR('/api/me/permissions', fetchPermissions, { revalidateOnFocus: false, shouldRetryOnError: false })
  if (!data?.permissions?.settings?.edit) return null

  return (
    <Link href="/settings?tab=workspace" className="inline-block text-xs font-semibold text-primary underline-offset-4 hover:underline">
      Reja o&apos;rnatish
    </Link>
  )
}

export function DashboardSalesTargetCard({
  stats,
  currency: responseCurrency,
  filtered = false,
}: {
  stats: TargetStats | null
  currency?: string
  /** Savdo filial/voronka bo'yicha cheklangan, reja esa yo'q */
  filtered?: boolean
}) {
  const currency = useDashboardCurrency(responseCurrency)
  const formatCurrency = (cents: number) => formatMoneyFromCents(cents, currency)
  const targetCents = stats?.targetCents ?? 0
  const actualCents = stats?.actualCents ?? 0
  // Faqat serverdan kelgan haqiqiy (kumulyativ) ma'lumot — sun'iy egri chiziq chizilmaydi
  const chartData = stats?.chartData ?? []

  if (!stats) {
    return (
      <section className="flex h-full min-h-65 items-center justify-center rounded-[24px] border border-border/70 bg-neutral-50/85 p-5 text-center font-mono shadow-sm dark:bg-neutral-900/65">
        <div className="space-y-2">
          <Target className="mx-auto h-8 w-8 text-neutral-500 dark:text-neutral-400 opacity-25" />
          <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Savdo rejasi o&apos;rnatilmagan</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Ushbu davr uchun reja topilmadi.</p>
          <SetTargetLink />
        </div>
      </section>
    )
  }

  const fulfillment = Math.max(0, stats.fulfillment || 0)
  const remainingCents = Math.max(targetCents - actualCents, 0)
  const progressWidth = Math.min(100, fulfillment)

  return (
    <section className="h-full min-h-70 overflow-hidden rounded-[24px] border border-border/70 font-mono text-neutral-950 dark:text-neutral-50 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Savdo rejasi</p>
          <p className="mt-0.5 truncate text-[9px] font-bold uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
            {TARGET_PERIOD_LABELS[stats.period] ?? stats.period} / {formatChartTick(stats.startDate)} – {formatChartTick(stats.endDate)}
          </p>
        </div>
        <span className="rounded-full border border-border/70 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
          {Math.round(fulfillment)}%
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_50%] gap-3 border-b border-border/70 p-3">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
            Reja davridagi yopilgan savdo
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

        {chartData.length === 0 ? (
          <div className="flex h-20 w-full items-center justify-center rounded-xl border border-dashed border-border/70 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
            Grafik uchun ma&apos;lumot yo&apos;q
          </div>
        ) : (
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
                  labelFormatter={(value) => formatChartTick(String(value))}
                  valueFormatter={(value) => formatCurrency(Number(value) * 100)}
                />
              }
            />
            <Line dataKey="target" type="monotone" stroke="var(--color-target)" strokeOpacity={0.45} strokeWidth={2} dot={false} />
            <Line dataKey="actual" type="monotone" stroke="var(--color-actual)" strokeWidth={2.5} dot={false} />
          </LineChart>
        </ChartContainer>
        )}
      </div>

      <div className="space-y-2 border-b border-border/70 px-3 py-3">
        <p className="truncate text-xs font-semibold text-neutral-500 dark:text-neutral-400">
          {fulfillment >= 100 ? 'Maqsadga erishildi.' : `Maqsadga ${formatCurrency(remainingCents)} qoldi.`}
        </p>
        <TargetProgressBar
          performers={stats.performers ?? []}
          targetCents={targetCents}
          progressWidth={progressWidth}
        />
        <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
          <span>{Math.round(fulfillment)}% bajarildi</span>
          <span>Maqsad: {formatCurrency(targetCents)}</span>
        </div>
        {filtered ? (
          <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
            Reja barcha filial va voronkalar uchun, savdo esa faqat tanlangan filtr bo&apos;yicha.
          </p>
        ) : null}
      </div>

      <div className="px-3 py-3">
        <div className="mb-2">
          <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">Xodimlar</p>
          <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
            Reja bajarilishi bo'yicha
          </p>
        </div>
        {stats.performers?.length ? (
          <div className="overflow-hidden rounded-xl border border-border/70">
            <div className="grid grid-cols-[minmax(0,1fr)_62px_82px] border-b border-border/70 px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
              <span>Ism</span>
              <span>Reja</span>
              <span className="text-right">Summa</span>
            </div>
            <div className="min-h-72 overflow-y-auto">
              {stats.performers.map((performer, index) => (
                <PerformerRow key={performer.userId} color={ROW_COLORS[index % ROW_COLORS.length]} performer={performer} formatCurrency={formatCurrency} />
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-border/70 bg-neutral-200/30  px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400 dark:bg-neutral-950/30">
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
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200/60 dark:bg-neutral-800">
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
    <div className="flex h-1.5 overflow-hidden rounded-full bg-neutral-200/60 dark:bg-neutral-800">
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

function PerformerRow({
  color,
  performer,
  formatCurrency,
}: {
  color: string
  performer: NonNullable<TargetStats['performers']>[number]
  formatCurrency: (cents: number) => string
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
            {performer.targetPeriod ? ` · reja: ${TARGET_PERIOD_LABELS[performer.targetPeriod] ?? performer.targetPeriod}` : ''}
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
          {Math.round(performer.sharePercent)}% ulush
        </p>
      </div>
    </div>
  )
}

/** `value` — workspace vaqtidagi kun (YYYY-MM-DD), brauzer mintaqasiga o'tkazilmaydi */
function formatChartTick(value: string): string {
  const [, month, day] = value.split('-').map(Number)
  if (!month || !day) return value
  return `${day} ${UZ_MONTH_SHORT_LABELS[month - 1] ?? ''}`.trim()
}
