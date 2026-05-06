'use client'

import * as React from 'react'
import { Bar, BarChart, Cell, XAxis } from 'recharts'
import { type ChartConfig, ChartContainer } from '@/components/evilcharts/ui/chart'
import { Card, CardContent } from '@/components/ui/card'

const SQUARE_SIZE = 10
const GAP = 2
const CELL_SIZE = SQUARE_SIZE + GAP
const FUNNEL_COLORS = ['#FF7A3F', '#2B7FFF', '#10B981', '#00B8DB', '#9B5CFF', '#FF3F6C'] as const

interface FunnelData {
  stageId?: string
  stageName: string
  count: number
  stageColor: string
  conversionRate?: number
  dropOffRate?: number
}

interface FunnelChartPoint {
  axisLabel: string
  color: string
  count: number
  stageId?: string
  stageName: string
}

interface ConversionFunnelWidgetProps {
  data: FunnelData[]
  onClickStage?: (stageId: string) => void
}

interface GridBarProps {
  x?: number
  y?: number
  width?: number
  height?: number
  fill?: string
}

const chartConfig = {
  count: {
    label: 'Bitimlar',
    colors: {
      light: ['#FF7A3F'],
      dark: ['#FFB020'],
    },
  },
} satisfies ChartConfig

function GridBarBackground(props: GridBarProps) {
  const { fill, x, y, width, height } = props
  const xPos = Number(x ?? 0)
  const yPos = Number(y ?? 0)
  const realWidth = Number(width ?? 0)
  const realHeight = Number(height ?? 0)

  if (realHeight <= 0) {
    return null
  }

  const numSquares = Math.floor(realHeight / CELL_SIZE)
  const squareSize = Math.min(SQUARE_SIZE, Math.max(2, realWidth - 2))
  const squareX = xPos + Math.floor((realWidth - squareSize) / 2)
  const bottomY = yPos + realHeight

  return (
    <>
      {Array.from({ length: numSquares }, (_, i) => {
        const squareY = bottomY - (i + 1) * CELL_SIZE + GAP
        return (
          <rect
            className="opacity-25 dark:opacity-15"
            fill={fill ?? 'var(--muted-foreground)'}
            height={squareSize}
            key={i}
            width={squareSize}
            x={squareX}
            y={squareY}
          />
        )
      })}
    </>
  )
}

function GridBarShape(props: GridBarProps) {
  const { fill, x, y, width, height } = props
  const xPos = Number(x ?? 0)
  const yPos = Number(y ?? 0)
  const realWidth = Number(width ?? 0)
  const realHeight = Number(height ?? 0)

  if (realHeight <= 0) {
    return null
  }

  const numSquares = Math.max(1, Math.floor(realHeight / CELL_SIZE))
  const squareSize = Math.min(SQUARE_SIZE, Math.max(2, realWidth - 2))
  const squareX = xPos + Math.floor((realWidth - squareSize) / 2)
  const bottomY = yPos + realHeight

  return (
    <>
      {Array.from({ length: numSquares }, (_, i) => {
        const squareY = bottomY - (i + 1) * CELL_SIZE + GAP
        return (
          <rect
            fill={fill}
            height={squareSize}
            key={i}
            width={squareSize}
            x={squareX}
            y={squareY}
          />
        )
      })}
    </>
  )
}

export function ConversionFunnelWidget({ data, onClickStage }: ConversionFunnelWidgetProps) {
  const chartData = React.useMemo(() => buildChartData(data), [data])
  const labelInterval = React.useMemo(
    () => Math.max(0, Math.ceil(chartData.length / 6) - 1),
    [chartData.length]
  )
  const total = React.useMemo(() => chartData.reduce((sum, item) => sum + item.count, 0), [chartData])
  const peak = React.useMemo(() => {
    return chartData.reduce(
      (max, item) => (item.count > max.count ? item : max),
      chartData[0] ?? { axisLabel: '-', color: FUNNEL_COLORS[0], count: 0, stageName: '-' }
    )
  }, [chartData])

  return (
    <Card className="h-full min-h-[320px] overflow-hidden border-border/70 bg-card/70 font-mono text-card-foreground shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#171717]/65">
      <CardContent className="flex h-full flex-col p-4">
        <div className="flex flex-row justify-between gap-4">
          <div className="flex min-w-0 flex-row">
            <div className="flex flex-col gap-2">
              <span className="text-xs text-muted-foreground">{'[Σ] Jami bitim'}</span>
              <span className="text-3xl font-semibold tracking-tighter text-foreground">
                {total.toLocaleString('en-US')}
              </span>
            </div>
            <hr className="mx-4 h-full border-l border-dashed border-border/70" />
            <div className="flex min-w-0 flex-col gap-2">
              <span className="text-xs text-muted-foreground">{'[↑] Eng ko\'p bosqich'}</span>
              <span className="truncate text-2xl font-semibold tracking-tight text-foreground" title={peak.stageName}>
                {peak.stageName}
              </span>
            </div>
          </div>
          <div className="hidden flex-col justify-end gap-1 text-right sm:flex">
            <span className="text-[10px] text-muted-foreground">
              {'// BOSQICH: '}
              <span className="text-foreground">{chartData.length.toLocaleString('en-US')} ta</span>
            </span>
            <span className="text-[10px] text-muted-foreground">
              {'// ENG KO\'P: '}
              <span className="text-foreground">{peak.count.toLocaleString('en-US')} ta</span>
            </span>
          </div>
        </div>

        <hr className="my-4 border-t border-dashed border-border/70" />

        {chartData.length > 0 ? (
          <ChartContainer config={chartConfig} className="aspect-auto min-h-0 flex-1">
            <BarChart
              accessibilityLayer
              data={chartData}
              margin={{ bottom: 0, left: 0, right: 0, top: 4 }}
            >
              <XAxis
                axisLine={false}
                dataKey="axisLabel"
                height={36}
                interval={labelInterval}
                minTickGap={18}
                tick={{ fontSize: 10 }}
                tickLine={false}
                tickMargin={8}
              />
              <Bar
                activeBar={GridBarShape}
                background={GridBarBackground}
                dataKey="count"
                fill="var(--muted-foreground)"
                shape={GridBarShape}
              >
                {chartData.map((stage) => (
                  <Cell
                    className={stage.stageId ? 'cursor-pointer' : undefined}
                    fill={stage.color}
                    key={`${stage.stageId ?? stage.stageName}-${stage.axisLabel}`}
                    onClick={() => {
                      if (stage.stageId) {
                        onClickStage?.(stage.stageId)
                      }
                    }}
                  />
                ))}
              </Bar>
            </BarChart>
          </ChartContainer>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border/70 bg-muted/30 text-sm text-muted-foreground dark:bg-black/30">
            Voronka bosqichlari topilmadi.
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function buildChartData(data: FunnelData[]): FunnelChartPoint[] {
  return data
    .filter((stage) => stage.count > 0 || stage.stageName.trim().length > 0)
    .map((stage, index) => ({
      axisLabel: shortenStageLabel(stage.stageName, index),
      color: FUNNEL_COLORS[index % FUNNEL_COLORS.length],
      count: stage.count,
      stageId: stage.stageId,
      stageName: stage.stageName,
    }))
}

function shortenStageLabel(stageName: string, index: number): string {
  const trimmed = stageName.trim()
  if (!trimmed) {
    return `Bosqich ${index + 1}`
  }

  if (trimmed.length <= 12) {
    return trimmed
  }

  return `${trimmed.slice(0, 11)}...`
}
