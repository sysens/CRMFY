'use client'

import * as React from 'react'
import { Area, AreaChart, CartesianGrid, XAxis } from 'recharts'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ForecastPoint } from '../types'
import { formatMoneyFromCents, useDashboardCurrency } from '../dashboard-currency'
import { LeadSourcesWidget } from './LeadSourcesWidget'
import { PipelineDistributionWidget } from './PipelineDistributionWidget'

type TimeRange = '90d' | '30d' | '7d'

interface ActivityChartPoint {
  created: number
  date: string
  won: number
}

interface SegmentChartData {
  fill: string
  name: string
  value: number
}

interface SalesActivityWidgetProps {
  forecast: ForecastPoint[]
  leadSourcesData: SegmentChartData[]
  pipelineDistributionData: SegmentChartData[]
  totalDealsValue: number
  /** Server javobidagi valyuta (summa shu valyutada hisoblangan) */
  currency?: string
}

const chartConfig = {
  created: {
    label: 'Yaratilgan',
    color: '#FACC15',
  },
  won: {
    label: 'Yutilgan',
    color: '#22C55E',
  },
} satisfies ChartConfig

export function SalesActivityWidget({
  forecast,
  leadSourcesData,
  pipelineDistributionData,
  totalDealsValue,
  currency: responseCurrency,
}: SalesActivityWidgetProps) {
  const currency = useDashboardCurrency(responseCurrency)
  const [timeRange, setTimeRange] = React.useState<TimeRange>('90d')
  const chartData = React.useMemo(() => buildActivityChartData(forecast), [forecast])
  const filteredData = React.useMemo(() => filterByTimeRange(chartData, timeRange), [chartData, timeRange])

  return (
    <section className="grid h-full min-h-105 grid-rows-2 gap-2">
      <Card className="min-h-0 overflow-hidden border-border/70 pt-0 text-neutral-950 dark:text-neutral-50 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm text-center font-mono">
        <CardHeader className="flex flex-row items-center gap-2 space-y-0 border-b border-border/70 px-3 py-2">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <CardTitle className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Bitimlar faolligi</CardTitle>
            <CardDescription className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
              Jami voronka: {formatMoneyFromCents(totalDealsValue, currency)}
            </CardDescription>
          </div>
          <Select value={timeRange} onValueChange={(value) => isTimeRange(value) && setTimeRange(value)}>
            <SelectTrigger className="h-7 w-26 rounded-full border-border/70 bg-neutral-50/80 px-2 text-[10px] font-bold uppercase dark:bg-neutral-950/70">
              <SelectValue placeholder="90 kun" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="90d" className="rounded-lg">90 kun</SelectItem>
              <SelectItem value="30d" className="rounded-lg">30 kun</SelectItem>
              <SelectItem value="7d" className="rounded-lg">7 kun</SelectItem>
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent className="h-[calc(100%-53px)] px-2 pb-2 pt-2 sm:px-3">
          <ChartContainer config={chartConfig} className="aspect-auto h-full w-full">
            <AreaChart data={filteredData} margin={{ bottom: 0, left: 0, right: 0, top: 2 }}>
              <defs>
                <linearGradient id="fillCreatedDeals" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-created)" stopOpacity={0.72} />
                  <stop offset="95%" stopColor="var(--color-created)" stopOpacity={0.08} />
                </linearGradient>
                <linearGradient id="fillWonDeals" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-won)" stopOpacity={0.72} />
                  <stop offset="95%" stopColor="var(--color-won)" stopOpacity={0.08} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 8" />
              <XAxis
                axisLine={false}
                dataKey="date"
                minTickGap={28}
                tickFormatter={(value: string) => formatChartTick(value)}
                tickLine={false}
                tickMargin={4}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    indicator="dot"
                    labelFormatter={(value) => formatChartTick(String(value))}
                    valueFormatter={(value) => `${Number(value).toLocaleString('uz-UZ')} ta`}
                  />
                }
              />
              <Area dataKey="won" fill="url(#fillWonDeals)" stackId="activity" stroke="var(--color-won)" type="natural" />
              <Area dataKey="created" fill="url(#fillCreatedDeals)" stackId="activity" stroke="var(--color-created)" type="natural" />
              <ChartLegend content={<ChartLegendContent className="-mt-1 justify-start px-1" />} />
            </AreaChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <div className="grid min-h-0 grid-cols-1 gap-2 md:grid-cols-2">
        <LeadSourcesWidget compact data={leadSourcesData} />
        <PipelineDistributionWidget compact data={pipelineDistributionData} />
      </div>
    </section>
  )
}

function buildActivityChartData(forecast: ForecastPoint[]): ActivityChartPoint[] {
  return forecast
    .filter((point) => Number.isFinite(point.value))
    .map((point, index) => ({
      created: point.value,
      date: point.date ?? `point-${index}`,
      won: point.won ?? 0,
    }))
}

function filterByTimeRange(data: ActivityChartPoint[], timeRange: TimeRange): ActivityChartPoint[] {
  if (data.length === 0 || !isIsoDate(data[data.length - 1].date)) {
    return data
  }

  const referenceDate = new Date(data[data.length - 1].date)
  const daysToSubtract = timeRange === '7d' ? 7 : timeRange === '30d' ? 30 : 90
  const startDate = new Date(referenceDate)
  startDate.setDate(startDate.getDate() - daysToSubtract)

  return data.filter((item) => new Date(item.date) >= startDate)
}

const UZ_MONTH_SHORT_LABELS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'] as const

/**
 * Kun kaliti (YYYY-MM-DD, server workspace timezone'ida hisoblagan) to'g'ridan-to'g'ri
 * o'qiladi — `new Date()` orqali brauzer timezone'iga o'tkazilmaydi (aks holda UTC−
 * mintaqalarda bir kun siljiydi).
 */
function formatChartTick(value: string): string {
  if (!isIsoDate(value)) {
    return value
  }

  const [, month, day] = value.split('-').map(Number)
  return `${day} ${UZ_MONTH_SHORT_LABELS[month - 1] ?? ''}`.trim()
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isTimeRange(value: string): value is TimeRange {
  return value === '90d' || value === '30d' || value === '7d'
}

