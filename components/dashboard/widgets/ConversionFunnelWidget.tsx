'use client'

import * as React from 'react'
import { Bar, BarChart, Cell, XAxis } from 'recharts'
import { type ChartConfig, ChartContainer } from '@/components/evilcharts/ui/chart'
import { ChartTooltip, ChartTooltipContent } from '@/components/evilcharts/ui/tooltip'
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
  /** Oldingi bosqichdagi bitimlar soniga nisbatan foiz */
  conversionRate?: number
}

interface FunnelChartPoint {
  axisLabel: string
  color: string
  conversionRate?: number
  count: number
  stageId?: string
  stageName: string
}

interface ConversionFunnelWidgetProps {
  data: FunnelData[]
  onClickStage?: (stageId: string) => void
}

interface GridBarProps {
  className?: string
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
  const { className, fill, x, y, width, height } = props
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
            className={className}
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
  const total = React.useMemo(() => chartData.reduce((sum, item) => sum + item.count, 0), [chartData])
  const peak = React.useMemo(() => {
    return chartData.reduce(
      (max, item) => (item.count > max.count ? item : max),
      chartData[0] ?? { axisLabel: '-', color: FUNNEL_COLORS[0], count: 0, stageName: '-' }
    )
  }, [chartData])

  return (
    <Card className="h-full min-h-[320px] overflow-hidden border-border/70 font-mono text-neutral-950 dark:text-neutral-50 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
      <CardContent className="flex h-full flex-col px-4">
        <div className="flex flex-row justify-between gap-4">
          <div className="flex min-w-0 flex-row">
            <div className="flex flex-col gap-2">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">{'[Σ] Jami bitim'}</span>
              <span className="text-3xl font-semibold tracking-tighter text-neutral-950 dark:text-neutral-50">
                {total.toLocaleString('en-US')}
              </span>
            </div>
            <hr className="mx-4 h-full border-l border-dashed border-border/70" />
            <div className="flex min-w-0 flex-col gap-2">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">{'[↑] Eng ko\'p bosqich'}</span>
              <span className="truncate text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50" title={peak.stageName}>
                {peak.stageName}
              </span>
            </div>
          </div>
          <div className="hidden flex-col justify-end gap-1 text-right sm:flex">
            <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
              {'// BOSQICH: '}
              <span className="text-neutral-950 dark:text-neutral-50">{chartData.length.toLocaleString('en-US')} ta</span>
            </span>
            <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
              {'// ENG KO\'P: '}
              <span className="text-neutral-950 dark:text-neutral-50">{peak.count.toLocaleString('en-US')} ta</span>
            </span>
          </div>
        </div>

        <hr className="my-2 border-t border-dashed border-border/70" />

        {chartData.length > 0 ? (
          <ChartContainer config={chartConfig} className="aspect-auto min-h-0 flex-1">
            <BarChart
              accessibilityLayer
              data={chartData}
              margin={{ bottom: 22, left: 0, right: 0, top: 4 }}
            >
              <XAxis
                angle={-55}
                axisLine={false}
                dataKey="axisLabel"
                height={74}
                interval={0}
                minTickGap={0}
                tick={{ fontSize: 10, textAnchor: 'end' }}
                tickLine={false}
                tickMargin={12}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    formatter={(value, _name, item) => <StageTooltip count={Number(value)} stage={item.payload as FunnelChartPoint} />}
                    hideLabel
                  />
                }
              />
              <Bar
                activeBar={GridBarShape}
                background={GridBarBackground}
                dataKey="count"
                fill="var(--muted-foreground)"
                // Cell'dagi onClick maxsus shape bilan ishlamaydi
                onClick={(bar) => {
                  const stageId = (bar.payload as FunnelChartPoint | undefined)?.stageId
                  if (stageId) onClickStage?.(stageId)
                }}
                shape={GridBarShape}
              >
                {chartData.map((stage) => (
                  <Cell
                    className={stage.stageId && onClickStage ? 'cursor-pointer' : undefined}
                    fill={stage.color}
                    key={`${stage.stageId ?? stage.stageName}-${stage.axisLabel}`}
                  />
                ))}
              </Bar>
            </BarChart>
          </ChartContainer>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 text-sm text-neutral-500 dark:text-neutral-400 dark:bg-neutral-950/30">
            Voronka bosqichlari topilmadi.
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function StageTooltip({ count, stage }: { count: number; stage: FunnelChartPoint }) {
  return (
    <div className="grid gap-1">
      <span className="font-medium">{stage.stageName}</span>
      <span>{count.toLocaleString('en-US')} ta bitim</span>
      {stage.conversionRate !== undefined ? (
        <span className="text-neutral-500 dark:text-neutral-400">Oldingi bosqichga nisbatan {stage.conversionRate}%</span>
      ) : null}
    </div>
  )
}

function buildChartData(data: FunnelData[]): FunnelChartPoint[] {
  return data
    .filter((stage) => stage.count > 0 || stage.stageName.trim().length > 0)
    .map((stage, index) => ({
      axisLabel: shortenStageLabel(stage.stageName, index),
      color: FUNNEL_COLORS[index % FUNNEL_COLORS.length],
      conversionRate: stage.conversionRate,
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
