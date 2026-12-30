'use client'

import { EvilRadialChart } from '@/components/evilcharts/charts/radial-chart'
import { type ChartConfig } from '@/components/evilcharts/ui/chart'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

interface ChartData {
  fill: string
  name: string
  value: number
}

interface PipelineDistributionWidgetProps {
  className?: string
  compact?: boolean
  data: ChartData[]
  subtitle?: string
  title?: string
}

interface RadialPoint {
  [key: string]: string | number
  key: string
  value: number
}

interface PipelineRow {
  color: string
  name: string
  value: number
}

const PALETTE = [
  { dark: '#34D399', light: '#10B981' },
  { dark: '#FDE047', light: '#FACC15' },
  { dark: '#A78BFA', light: '#8B5CF6' },
  { dark: '#FB7185', light: '#F43F5E' },
  { dark: '#38BDF8', light: '#0EA5E9' },
  { dark: '#9CA3AF', light: '#6B7280' },
]

export function PipelineDistributionWidget({
  className,
  compact = false,
  data,
  subtitle = "Bitimlar soni bo'yicha",
  title = 'Voronkalar taqsimoti',
}: PipelineDistributionWidgetProps) {
  const chartData = buildRadialData(data)
  const chartConfig = buildChartConfig(data)
  const pipelineRows = buildPipelineRows(data)

  return (
    <Card className={cn('h-full overflow-hidden border-border/70 font-mono text-neutral-950 dark:text-neutral-50 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm', className)}>
      <CardContent className={cn('flex h-full min-h-0 flex-col', compact ? 'px-2.5' : 'px-4')}>
        <div className="mb-1.5 min-w-0">
          <h3 className="truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">{title}</h3>
          <p className="truncate text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
            {subtitle}
          </p>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(124px,0.95fr)_minmax(0,1.05fr)] gap-2">
          {chartData.length ? (
            <>
              <PipelineList rows={pipelineRows} />
              <div className="flex min-h-0 items-start justify-center overflow-hidden">
                <EvilRadialChart
                  barSize={compact ? 8 : 11}
                  chartConfig={chartConfig}
                  chartProps={{
                    cx: '50%',
                    cy: '50%',
                    margin: { bottom: 0, left: 0, right: 0, top: 0 },
                  }}
                  className="aspect-auto h-[176px] max-h-full w-full p-0"
                  data={chartData}
                  dataKey="value"
                  glowingBars={chartData.slice(0, 2).map((item) => item.key)}
                  hideLegend
                  innerRadius="26%"
                  nameKey="key"
                  outerRadius="88%"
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

function buildPipelineRows(data: ChartData[]): PipelineRow[] {
  return data
    .filter((item) => item.value > 0)
    .map((item, index) => ({
      color: PALETTE[index % PALETTE.length].light,
      name: item.name,
      value: item.value,
    }))
}

function PipelineList({ rows }: { rows: PipelineRow[] }) {
  const maxValue = Math.max(1, ...rows.map((row) => row.value))

  return (
    <div className="min-h-0 overflow-y-auto">
      <div className="space-y-1.5">
        {rows.map((row, index) => (
          <div
            className="rounded-lg border border-border/55 bg-neutral-50 dark:bg-neutral-950/38 px-2 py-1.5 backdrop-blur-xl dark:bg-neutral-950/18"
            key={`${row.name}-${index}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                <span className="truncate text-[10px] font-semibold text-neutral-950 dark:text-neutral-50">{row.name}</span>
              </span>
              <span className="text-[10px] font-black tabular-nums text-neutral-950 dark:text-neutral-50">{row.value}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-neutral-200/50 dark:bg-neutral-800/50 dark:bg-neutral-50/10">
              <span
                className="block h-full rounded-full"
                style={{ backgroundColor: row.color, width: `${Math.max(5, (row.value / maxValue) * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function buildRadialData(data: ChartData[]): RadialPoint[] {
  return data
    .filter((item) => item.value > 0)
    .slice(0, 6)
    .map((item, index) => ({
      key: toChartKey(item.name, index),
      value: item.value,
    }))
}

function buildChartConfig(data: ChartData[]): ChartConfig {
  return data
    .filter((item) => item.value > 0)
    .slice(0, 6)
    .reduce<ChartConfig>((config, item, index) => {
      const color = PALETTE[index % PALETTE.length]
      config[toChartKey(item.name, index)] = {
        label: item.name,
        colors: {
          light: [color.light],
          dark: [color.dark],
        },
      }
      return config
    }, {})
}

function toChartKey(value: string, index: number): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

  return `${slug || 'pipeline'}-${index + 1}`
}

function EmptyChartState() {
  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-border/60 bg-neutral-200/30 dark:bg-neutral-800/30 text-xs text-neutral-500 dark:text-neutral-400 dark:bg-neutral-950/20">
      Ma'lumot yo'q
    </div>
  )
}
