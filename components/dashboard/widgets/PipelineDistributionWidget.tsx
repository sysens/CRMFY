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
}

interface RadialPoint {
  [key: string]: string | number
  key: string
  value: number
}

const PALETTE = [
  { dark: '#34D399', light: '#10B981' },
  { dark: '#FDE047', light: '#FACC15' },
  { dark: '#A78BFA', light: '#8B5CF6' },
  { dark: '#FB7185', light: '#F43F5E' },
  { dark: '#9CA3AF', light: '#6B7280' },
]

export function PipelineDistributionWidget({ className, compact = false, data }: PipelineDistributionWidgetProps) {
  const chartData = buildRadialData(data)
  const chartConfig = buildChartConfig(data)

  return (
    <Card className={cn('h-full overflow-hidden border-border/70 bg-card/70 font-mono text-card-foreground shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#171717]/65', className)}>
      <CardContent className={cn('flex h-full min-h-0 flex-col', compact ? 'px-2.5' : 'px-4')}>
        <div className="mb-1.5 min-w-0">
          <h3 className="truncate text-xs font-semibold text-foreground">Voronkalar taqsimoti</h3>
          <p className="truncate text-[9px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Bitimlar soni bo'yicha
          </p>
        </div>
        <div className="min-h-0 flex-1">
          {chartData.length ? (
            <EvilRadialChart
              barSize={compact ? 8 : 12}
              chartConfig={chartConfig}
              className="aspect-auto h-full w-full p-1"
              data={chartData}
              dataKey="value"
              glowingBars={chartData.slice(0, 2).map((item) => item.key)}
              hideLegend={compact}
              innerRadius="28%"
              nameKey="key"
            />
          ) : (
            <EmptyChartState />
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function buildRadialData(data: ChartData[]): RadialPoint[] {
  return data
    .filter((item) => item.value > 0)
    .slice(0, 5)
    .map((item, index) => ({
      key: toChartKey(item.name, index),
      value: item.value,
    }))
}

function buildChartConfig(data: ChartData[]): ChartConfig {
  return data
    .filter((item) => item.value > 0)
    .slice(0, 5)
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
    <div className="flex h-full items-center justify-center rounded-xl border border-border/60 bg-muted/30 text-xs text-muted-foreground dark:bg-black/20">
      Ma'lumot yo'q
    </div>
  )
}
