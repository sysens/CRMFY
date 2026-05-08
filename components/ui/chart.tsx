'use client'

import * as React from 'react'
import { Legend as RechartsLegend, ResponsiveContainer, Tooltip as RechartsTooltip } from 'recharts'

import { cn } from '@/lib/utils'

type ChartConfigItem = {
  label?: React.ReactNode
  color?: string
}

export type ChartConfig = Record<string, ChartConfigItem>

type ChartContextValue = {
  config: ChartConfig
}

const ChartContext = React.createContext<ChartContextValue | null>(null)

function useChart() {
  const context = React.useContext(ChartContext)
  if (!context) {
    throw new Error('useChart must be used within a <ChartContainer />')
  }

  return context
}

type ChartContainerProps = React.ComponentProps<'div'> & {
  config: ChartConfig
  children: React.ReactElement
}

type ChartStyle = React.CSSProperties & Record<`--color-${string}`, string>

function ChartContainer({ id, className, children, config, style, ...props }: ChartContainerProps) {
  const uniqueId = React.useId()
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, '')}`
  const chartStyle = Object.entries(config).reduce<ChartStyle>((acc, [key, value]) => {
    if (value.color) {
      acc[`--color-${key}`] = value.color
    }
    return acc
  }, {})

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-chart={chartId}
        className={cn(
          "flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot]:stroke-transparent [&_.recharts-layer]:outline-none [&_.recharts-sector]:outline-none [&_.recharts-sector]:stroke-transparent [&_.recharts-surface]:outline-none",
          className
        )}
        style={{ ...chartStyle, ...style }}
        {...props}
      >
        <ResponsiveContainer>{children}</ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

const ChartTooltip = RechartsTooltip
const ChartLegend = RechartsLegend

type ChartPayloadItem = {
  dataKey?: string | number
  name?: string | number
  value?: string | number
  color?: string
  fill?: string
  stroke?: string
}

type ChartTooltipContentProps = {
  active?: boolean
  className?: string
  hideLabel?: boolean
  indicator?: 'dot' | 'line' | 'dashed'
  label?: string | number
  labelFormatter?: (label: string | number) => React.ReactNode
  nameKey?: string
  payload?: ChartPayloadItem[]
  valueFormatter?: (value: string | number, name: string) => React.ReactNode
}

function getItemKey(item: ChartPayloadItem, nameKey?: string): string {
  const key = nameKey === 'name' ? item.name : item.dataKey ?? item.name
  return key === undefined ? '' : String(key)
}

function getItemColor(item: ChartPayloadItem, configItem?: ChartConfigItem): string {
  return configItem?.color ?? item.color ?? item.stroke ?? item.fill ?? 'currentColor'
}

function ChartTooltipContent({
  active,
  className,
  hideLabel = false,
  indicator = 'dot',
  label,
  labelFormatter,
  nameKey,
  payload,
  valueFormatter,
}: ChartTooltipContentProps) {
  const { config } = useChart()

  if (!active || !payload?.length) {
    return null
  }

  return (
    <div
      className={cn(
        'grid min-w-[8rem] gap-1.5 rounded-lg border border-border/60 bg-neutral-50/90 dark:bg-neutral-950/90 px-2.5 py-2 text-xs shadow-xl backdrop-blur',
        className
      )}
    >
      {!hideLabel && label !== undefined ? (
        <div className="font-medium text-neutral-950 dark:text-neutral-50">
          {labelFormatter ? labelFormatter(label) : label}
        </div>
      ) : null}
      <div className="grid gap-1.5">
        {payload.map((item) => {
          const key = getItemKey(item, nameKey)
          const configItem = config[key]
          const color = getItemColor(item, configItem)
          const labelText = configItem?.label ?? item.name ?? key
          const value = item.value ?? ''

          return (
            <div key={`${key}-${value}`} className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  'shrink-0',
                  indicator === 'dot' && 'h-2.5 w-2.5 rounded-full',
                  indicator === 'line' && 'h-0.5 w-3 rounded-full',
                  indicator === 'dashed' && 'h-0.5 w-3 rounded-full border-t border-dashed bg-transparent'
                )}
                style={{ backgroundColor: indicator === 'dashed' ? undefined : color, borderColor: color }}
              />
              <span className="min-w-0 flex-1 truncate text-neutral-500 dark:text-neutral-400">{labelText}</span>
              <span className="font-mono font-medium text-neutral-950 dark:text-neutral-50">
                {valueFormatter ? valueFormatter(value, key) : value}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

type ChartLegendPayloadItem = {
  color?: string
  dataKey?: string | number
  value?: string | number
}

type ChartLegendContentProps = {
  className?: string
  payload?: ChartLegendPayloadItem[]
}

function ChartLegendContent({ className, payload }: ChartLegendContentProps) {
  const { config } = useChart()

  if (!payload?.length) {
    return null
  }

  return (
    <div className={cn('flex items-center justify-center gap-3 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400', className)}>
      {payload.map((item) => {
        const key = item.dataKey === undefined ? String(item.value ?? '') : String(item.dataKey)
        const configItem = config[key]
        const labelText = configItem?.label ?? item.value ?? key
        const color = configItem?.color ?? item.color ?? 'currentColor'

        return (
          <div key={key} className="flex min-w-0 items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <span className="truncate">{labelText}</span>
          </div>
        )
      })}
    </div>
  )
}

export { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent }
