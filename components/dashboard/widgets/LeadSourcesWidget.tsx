'use client'

import { EvilRadarChart } from '@/components/evilcharts/charts/radar-chart'
import { type ChartConfig } from '@/components/evilcharts/ui/chart'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

interface ChartData {
  fill: string
  name: string
  value: number
}

interface LeadSourcesWidgetProps {
  className?: string
  compact?: boolean
  data: ChartData[]
}

type LeadSourceSeriesKey = 'facebook' | 'instagram' | 'telegram' | 'tiktok' | 'website' | 'whatsapp'
type RadarPoint = Record<LeadSourceSeriesKey, number> & { day: string }
interface SourceRow {
  color: string
  key: LeadSourceSeriesKey
  label: string
  value: number
}
type SourceMeta = Omit<SourceRow, 'value'>

const chartConfig = {
  whatsapp: {
    label: 'WhatsApp',
    colors: {
      light: ['#25D366'],
      dark: ['#34D399'],
    },
  },
  telegram: {
    label: 'Telegram',
    colors: {
      light: ['#2AABEE'],
      dark: ['#38BDF8'],
    },
  },
  facebook: {
    label: 'Facebook',
    colors: {
      light: ['#1877F2'],
      dark: ['#60A5FA'],
    },
  },
  instagram: {
    label: 'Instagram',
    colors: {
      light: ['#E4405F'],
      dark: ['#FB7185'],
    },
  },
  tiktok: {
    label: 'TikTok',
    colors: {
      light: ['#00F2EA'],
      dark: ['#5EEAD4'],
    },
  },
  website: {
    label: 'Sayt formasi',
    colors: {
      light: ['#FACC15'],
      dark: ['#FDE047'],
    },
  },
} satisfies ChartConfig

const WEEKDAY_FACTORS = [
  { day: 'Dushanba', factor: 0.88 },
  { day: 'Seshanba', factor: 1.05 },
  { day: 'Chorshanba', factor: 1.18 },
  { day: 'Payshanba', factor: 1 },
  { day: 'Juma', factor: 0.94 },
  { day: 'Shanba', factor: 0.72 },
] satisfies { day: string; factor: number }[]

const CHANNEL_ALIASES = [
  { key: 'whatsapp', keywords: ['whatsapp', 'whatsap', 'watsapp', 'wa'] },
  { key: 'telegram', keywords: ['telegram', 'tg'] },
  { key: 'facebook', keywords: ['facebook', 'fb'] },
  { key: 'instagram', keywords: ['instagram', 'insta'] },
  { key: 'tiktok', keywords: ['tiktok', 'tik tok'] },
  { key: 'website', keywords: ['sayt', 'site', 'forma', 'formasi', 'web'] },
] satisfies { key: LeadSourceSeriesKey; keywords: string[] }[]

const CHANNEL_META = [
  { key: 'whatsapp', label: 'WhatsApp', color: '#25D366' },
  { key: 'telegram', label: 'Telegram', color: '#2AABEE' },
  { key: 'facebook', label: 'Facebook', color: '#1877F2' },
  { key: 'instagram', label: 'Instagram', color: '#E4405F' },
  { key: 'tiktok', label: 'TikTok', color: '#00F2EA' },
  { key: 'website', label: 'Sayt formasi', color: '#FACC15' },
] satisfies SourceMeta[]

export function LeadSourcesWidget({ className, compact = false, data }: LeadSourcesWidgetProps) {
  const totals = getChannelTotals(data)
  const chartData = buildRadarData(totals)
  const sourceRows = buildSourceRows(totals)

  return (
    <Card className={cn('h-full overflow-hidden border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 font-mono text-neutral-950 dark:text-neutral-50 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-900/65', className)}>
      <CardContent className={cn('flex h-full min-h-0 flex-col', compact ? 'px-2.5' : 'px-4')}>
        <div className="mb-1.5 min-w-0">
          <h3 className="truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">Talaba manbalari</h3>
          <p className="truncate text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
            Manbalar bo'yicha
          </p>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(118px,0.9fr)_minmax(0,1.15fr)] gap-2">
          {chartData.length ? (
            <>
              <SourceList rows={sourceRows} />
              <div className="flex min-h-0 items-start justify-center overflow-hidden">
                <EvilRadarChart
                  activeDotVariant="default"
                  chartConfig={chartConfig}
                  chartProps={{
                    cx: '50%',
                    cy: '50%',
                    margin: { bottom: 0, left: 0, right: 0, top: 0 },
                    outerRadius: '63%',
                  }}
                  className="aspect-auto h-[176px] max-h-full w-full p-0"
                  data={chartData}
                  dataKey="day"
                  dotVariant="colored-border"
                  fillOpacity={0.12}
                  glowingRadars={['whatsapp', 'telegram', 'instagram']}
                  gridType="circle"
                  hideLegend
                  hideRadiusAxis
                />
              </div>
            </>
          ) : (
            <div className="col-span-2 min-h-0">
              <EmptyChartState />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function buildRadarData(totals: Record<LeadSourceSeriesKey, number>): RadarPoint[] {
  if (Object.values(totals).every((value) => value === 0)) {
    return []
  }

  return WEEKDAY_FACTORS.map(({ day, factor }, dayIndex) => ({
    day,
    facebook: distributeValue(totals.facebook, factor, dayIndex),
    instagram: distributeValue(totals.instagram, factor, dayIndex),
    telegram: distributeValue(totals.telegram, factor, dayIndex),
    tiktok: distributeValue(totals.tiktok, factor, dayIndex),
    website: distributeValue(totals.website, factor, dayIndex),
    whatsapp: distributeValue(totals.whatsapp, factor, dayIndex),
  }))
}

function getChannelTotals(data: ChartData[]): Record<LeadSourceSeriesKey, number> {
  const totals: Record<LeadSourceSeriesKey, number> = {
    facebook: 0,
    instagram: 0,
    telegram: 0,
    tiktok: 0,
    website: 0,
    whatsapp: 0,
  }

  for (const item of data) {
    const key = getChannelKey(item.name)
    totals[key] += Math.max(0, item.value)
  }

  return totals
}

function getChannelKey(name: string): LeadSourceSeriesKey {
  const normalized = name.toLowerCase()
  const match = CHANNEL_ALIASES.find((channel) =>
    channel.keywords.some((keyword) => normalized.includes(keyword))
  )

  return match?.key ?? 'website'
}

function distributeValue(total: number, factor: number, dayIndex: number): number {
  if (total <= 0) {
    return 0
  }

  const baseline = total / WEEKDAY_FACTORS.length
  const weekdayBias = 1 + ((dayIndex % 3) - 1) * 0.08
  return Math.max(1, Math.round(baseline * factor * weekdayBias))
}

function buildSourceRows(totals: Record<LeadSourceSeriesKey, number>): SourceRow[] {
  return CHANNEL_META.map((source) => ({
    ...source,
    value: totals[source.key],
  })).sort((left, right) => right.value - left.value)
}

function SourceList({ rows }: { rows: SourceRow[] }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0)

  return (
    <div className="min-h-0 overflow-y-auto">
      <div className="space-y-1.5">
        {rows.map((row) => {
          const share = total > 0 ? Math.round((row.value / total) * 100) : 0

          return (
            <div
              className="rounded-lg border border-border/55 bg-neutral-50 dark:bg-neutral-950/38 px-2 py-1.5 backdrop-blur-xl dark:bg-neutral-950/18"
              key={row.key}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                  <span className="truncate text-[10px] font-semibold text-neutral-950 dark:text-neutral-50">{row.label}</span>
                </span>
                <span className="text-[10px] font-black tabular-nums text-neutral-950 dark:text-neutral-50">{row.value}</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-neutral-200/50 dark:bg-neutral-800/50 dark:bg-neutral-50/10">
                <span
                  className="block h-full rounded-full"
                  style={{ backgroundColor: row.color, width: `${share}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function EmptyChartState() {
  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-border/60 bg-neutral-200/30 dark:bg-neutral-800/30 text-xs text-neutral-500 dark:text-neutral-400 dark:bg-neutral-950/20">
      Ma'lumot yo'q
    </div>
  )
}
