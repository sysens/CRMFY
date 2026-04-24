'use client'

import { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'

interface FunnelStage {
  stageId: string
  stageName: string
  color: string
  count: number
  won: number
  lost: number
  active: number
  percentage: number
  value: number
}

interface FunnelData {
  funnel: FunnelStage[]
  pipeline: { id: string; name: string } | null
  pipelines: { id: string; name: string }[]
  totalDeals: number
}

function formatCurrency(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`
  return `$${value.toFixed(0)}`
}

export function SalesFunnel({ period = '30d' }: { period?: string }) {
  const [data, setData] = useState<FunnelData | null>(null)
  const [selectedPipeline, setSelectedPipeline] = useState<string>('')
  const [hasLoaded, setHasLoaded] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams({ period })
    if (selectedPipeline) params.set('pipelineId', selectedPipeline)

    fetch(`/api/analytics/funnel?${params}`)
      .then(r => r.json())
      .then(d => {
        setData(d)
        setHasLoaded(true)
      })
      .catch(() => setHasLoaded(true))
  }, [period, selectedPipeline])

  if (!hasLoaded && !data) {
    return (
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="h-6 w-40 animate-pulse rounded bg-muted mb-4" />
        <div className="space-y-3">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-10 animate-pulse rounded bg-muted" style={{ width: `${100 - i * 15}%` }} />
          ))}
        </div>
      </div>
    )
  }

  if (!data || data.funnel.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
        Voronka ma'lumotlari mavjud emas
      </div>
    )
  }

  const maxCount = Math.max(...data.funnel.map(s => s.count), 1)

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold">Sotuv voronkasi</h3>
        {data.pipelines.length > 1 && (
          <select
            value={selectedPipeline || data.pipeline?.id || ''}
            onChange={e => setSelectedPipeline(e.target.value)}
            className="h-7 rounded-md border border-border bg-background px-2 text-xs"
          >
            {data.pipelines.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
      </div>

      <div className="space-y-2">
        {data.funnel.map((stage, i) => {
          const widthPct = Math.max((stage.count / maxCount) * 100, 8)
          return (
            <div key={stage.stageId} className="group">
              <div className="flex items-center gap-3">
                <div className="w-24 shrink-0 text-right">
                  <span className="text-xs font-medium text-muted-foreground">{stage.stageName}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div
                    className={cn(
                      "relative h-9 rounded-md transition-all duration-300 group-hover:opacity-90",
                      i === 0 && "rounded-t-lg",
                      i === data.funnel.length - 1 && "rounded-b-lg"
                    )}
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: stage.color || '#6366f1',
                      opacity: 0.15 + (0.85 * (data.funnel.length - i) / data.funnel.length),
                    }}
                  >
                    <div className="absolute inset-0 flex items-center justify-between px-3">
                      <span className="text-xs font-bold text-foreground">{stage.count}</span>
                      <span className="text-[10px] text-muted-foreground">{stage.percentage}%</span>
                    </div>
                  </div>
                </div>
                <div className="w-20 shrink-0 text-right">
                  <span className="text-xs font-medium text-muted-foreground">{formatCurrency(stage.value)}</span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
        <span className="text-xs text-muted-foreground">Jami: {data.totalDeals} ta bitim</span>
        <span className="text-xs text-muted-foreground">
          {data.pipeline?.name}
        </span>
      </div>
    </div>
  )
}
