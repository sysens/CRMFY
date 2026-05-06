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

interface RadarPoint {
  [key: string]: string | number
  source: string
  students: number
}

const chartConfig = {
  students: {
    label: 'Talabalar',
    colors: {
      light: ['#FACC15'],
      dark: ['#FDE047'],
    },
  },
} satisfies ChartConfig

export function LeadSourcesWidget({ className, compact = false, data }: LeadSourcesWidgetProps) {
  const chartData = buildRadarData(data)

  return (
    <Card className={cn('h-full overflow-hidden border-border/70 bg-card/70 font-mono text-card-foreground shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#171717]/65', className)}>
      <CardContent className={cn('flex h-full min-h-0 flex-col', compact ? 'px-2.5' : 'px-4')}>
        <div className="mb-1.5 min-w-0">
          <h3 className="truncate text-xs font-semibold text-foreground">Talaba manbalari</h3>
          <p className="truncate text-[9px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Manbalar bo'yicha
          </p>
        </div>
        <div className="min-h-0 flex-1">
          {chartData.length ? (
            <EvilRadarChart
              activeDotVariant="default"
              chartConfig={chartConfig}
              className="aspect-auto h-full w-full p-1"
              data={chartData}
              dataKey="source"
              dotVariant="colored-border"
              gridType="circle"
              hideLegend={compact}
              hideRadiusAxis
            />
          ) : (
            <EmptyChartState />
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function buildRadarData(data: ChartData[]): RadarPoint[] {
  return data
    .filter((item) => item.value > 0)
    .slice(0, 6)
    .map((item) => ({
      source: item.name,
      students: item.value,
    }))
}

function EmptyChartState() {
  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-border/60 bg-muted/30 text-xs text-muted-foreground dark:bg-black/20">
      Ma'lumot yo'q
    </div>
  )
}
