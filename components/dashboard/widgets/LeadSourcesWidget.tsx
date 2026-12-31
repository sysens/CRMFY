'use client'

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

export function LeadSourcesWidget({ className, compact = false, data }: LeadSourcesWidgetProps) {
  const rows = data.filter((source) => source.value > 0).sort((left, right) => right.value - left.value)

  return (
    <Card className={cn('h-full overflow-hidden border-border/70 font-mono text-neutral-950 dark:text-neutral-50 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm', className)}>
      <CardContent className={cn('flex h-full min-h-0 flex-col', compact ? 'px-2.5' : 'px-4')}>
        <div className="mb-1.5 min-w-0">
          <h3 className="truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">Bitim manbalari</h3>
          <p className="truncate text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
            Bitimlar soni bo'yicha
          </p>
        </div>
        <div className="min-h-0 flex-1">{rows.length ? <SourceList rows={rows} /> : <EmptyChartState />}</div>
      </CardContent>
    </Card>
  )
}

function SourceList({ rows }: { rows: ChartData[] }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0)

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-1.5">
        {rows.map((row, index) => {
          const share = total > 0 ? Math.round((row.value / total) * 100) : 0

          return (
            <div
              className="rounded-lg border border-border/55 bg-neutral-50 dark:bg-neutral-950/38 px-2 py-1.5 backdrop-blur-xl dark:bg-neutral-950/18"
              key={`${index}-${row.name}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.fill }} />
                  <span className="truncate text-[10px] font-semibold text-neutral-950 dark:text-neutral-50">{row.name}</span>
                </span>
                <span className="text-[10px] font-black tabular-nums text-neutral-950 dark:text-neutral-50">{row.value}</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-neutral-200/50 dark:bg-neutral-800/50 dark:bg-neutral-50/10">
                <span
                  className="block h-full rounded-full"
                  style={{ backgroundColor: row.fill, width: `${share}%` }}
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
