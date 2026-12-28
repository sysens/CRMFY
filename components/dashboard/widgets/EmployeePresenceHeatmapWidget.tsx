'use client'

import * as React from 'react'
import {
  ContributionGraph,
  ContributionGraphBlock,
  ContributionGraphCalendar,
  ContributionGraphFooter,
  ContributionGraphLegend,
  ContributionGraphTotalCount,
} from '@/components/kibo-ui/contribution-graph'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { useEmployeePresenceHeatmap } from '../hooks/useDashboardWidgetData'
import type { EmployeePresenceHeatmapEmployee, EmployeePresenceHeatmapStats } from '../types'

interface EmployeePresenceHeatmapWidgetProps {
  data: EmployeePresenceHeatmapStats | null
}

interface HeatmapTooltipState {
  date: string
  pauses: string[]
  workMinutes: number
  x: number
  y: number
}

interface TooltipActivity {
  count: number
  date: string
  pauses?: { from: string; minutes: number; to: string }[]
}

const statusLabel: Record<EmployeePresenceHeatmapEmployee['status'], string> = {
  ONLINE: 'Liniyada',
  AWAY: 'Liniyada emas',
  OFFLINE: 'Ishda emas',
}

const statusClassName: Record<EmployeePresenceHeatmapEmployee['status'], string> = {
  ONLINE: 'bg-emerald-400',
  AWAY: 'bg-yellow-400',
  OFFLINE: 'bg-neutral-500/40',
}

/** Heatmap ma'lumoti alohida endpointdan, widget ko'ringanda yuklanadi */
export function DashboardEmployeePresenceHeatmap({ branchId }: { branchId?: string }) {
  const { data } = useEmployeePresenceHeatmap(branchId)
  return <EmployeePresenceHeatmapWidget data={data ?? null} />
}

export function EmployeePresenceHeatmapWidget({ data }: EmployeePresenceHeatmapWidgetProps) {
  const employees = React.useMemo(() => data?.employees ?? [], [data?.employees])
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(employees[0]?.userId ?? null)
  const [tooltip, setTooltip] = React.useState<HeatmapTooltipState | null>(null)

  React.useEffect(() => {
    if (employees.length === 0) {
      setSelectedUserId(null)
      return
    }

    if (!selectedUserId || !employees.some((employee) => employee.userId === selectedUserId)) {
      setSelectedUserId(employees[0].userId)
    }
  }, [employees, selectedUserId])

  const selectedEmployee = React.useMemo(
    () => employees.find((employee) => employee.userId === selectedUserId) ?? employees[0] ?? null,
    [employees, selectedUserId]
  )
  const activityByDate = React.useMemo(() => {
    const map = new Map<string, EmployeePresenceHeatmapEmployee['activities'][number]>()
    for (const activity of selectedEmployee?.activities ?? []) {
      map.set(activity.date, activity)
    }
    return map
  }, [selectedEmployee?.activities])

  const handleBlockHover = React.useCallback(
    (
      activity: TooltipActivity,
      event: React.MouseEvent<SVGRectElement>
    ) => {
      const pauses = (activity.pauses ?? []).map(
        (pause) => `${pause.from}-${pause.to} (${pause.minutes} daq)`
      )
      setTooltip({
        date: activity.date,
        pauses,
        workMinutes: activity.count,
        x: event.clientX,
        y: event.clientY,
      })
    },
    []
  )

  return (
    <Card className="relative h-full min-h-80 overflow-hidden gap-0 border-border/70 font-mono text-neutral-950 dark:text-neutral-50  bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
      <CardHeader className="border-b border-border/70 px-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Hodim ish vaqti</CardTitle>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
              Ish vaqti / {data?.year ?? new Date().getFullYear()}
            </p>
          </div>
          {selectedEmployee ? (
            <div className="shrink-0 text-right">
              <div className="text-lg font-semibold leading-none text-neutral-950 dark:text-neutral-50">
                {formatMinutes(selectedEmployee.totalMinutes)}
              </div>
              <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-neutral-500 dark:text-neutral-400">
                <span className={cn('h-1.5 w-1.5 rounded-full', statusClassName[selectedEmployee.status])} />
                {statusLabel[selectedEmployee.status]}
              </div>
            </div>
          ) : null}
        </div>

        {employees.length > 0 ? (
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {employees.map((employee) => (
              <button
                key={employee.userId}
                onClick={() => setSelectedUserId(employee.userId)}
                className={cn(
                  'shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition',
                  selectedEmployee?.userId === employee.userId
                    ? 'border-emerald-400/70 bg-emerald-400/15 text-neutral-950 dark:text-neutral-50'
                    : 'border-border/70 bg-neutral-200/50  text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50 dark:bg-neutral-950/50'
                )}
                type="button"
              >
                {employee.name}
              </button>
            ))}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="px-2 pt-2 h-full">
        {selectedEmployee ? (
          <ContributionGraph
            blockMargin={3}
            blockRadius={2}
            blockSize={8}
            className="w-full h-full justify-between max-w-full text-[11px] text-neutral-500 dark:text-neutral-400"
            data={selectedEmployee.activities}
            fontSize={11}
            labels={{
              legend: { less: 'Kam', more: "Ko'p" },
              months: ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'],
              totalCount: '{{count}} daqiqa / {{year}}',
            }}
            maxLevel={4}
            weekStart={1}
          >
            <ContributionGraphCalendar className="h-full rounded-lg border border-border/50 bg-neutral-50/45 p-3 shadow-inner backdrop-blur-xl dark:bg-neutral-950/35">
              {({ activity, dayIndex, weekIndex }) => (
                <ContributionGraphBlock
                  activity={activity}
                  className="stroke-zinc-300/80 data-[level='0']:fill-zinc-300 data-[level='1']:fill-emerald-200 data-[level='2']:fill-emerald-400 data-[level='3']:fill-emerald-500 data-[level='4']:fill-emerald-700 dark:stroke-border/30 dark:data-[level='0']:fill-white/15 dark:data-[level='1']:fill-emerald-950 dark:data-[level='2']:fill-emerald-800 dark:data-[level='3']:fill-emerald-500 dark:data-[level='4']:fill-emerald-300"
                  dayIndex={dayIndex}
                  onMouseEnter={(event) => handleBlockHover(activityByDate.get(activity.date) ?? activity, event)}
                  onMouseLeave={() => setTooltip(null)}
                  onMouseMove={(event) => handleBlockHover(activityByDate.get(activity.date) ?? activity, event)}
                  weekIndex={weekIndex}
                />
              )}
            </ContributionGraphCalendar>
            <ContributionGraphFooter className="mt-2 items-center text-[11px] text-neutral-500 dark:text-neutral-400">
              <ContributionGraphTotalCount />
              <ContributionGraphLegend>
                {({ level }) => (
                  <svg height={8} width={8}>
                    <title>{`${level} level`}</title>
                    <rect
                      className="stroke-zinc-300/80 data-[level='0']:fill-zinc-300 data-[level='1']:fill-emerald-200 data-[level='2']:fill-emerald-400 data-[level='3']:fill-emerald-500 data-[level='4']:fill-emerald-700 dark:stroke-border/30 dark:data-[level='0']:fill-white/15 dark:data-[level='1']:fill-emerald-950 dark:data-[level='2']:fill-emerald-800 dark:data-[level='3']:fill-emerald-500 dark:data-[level='4']:fill-emerald-300"
                      data-level={level}
                      height={8}
                      rx={2}
                      ry={2}
                      width={8}
                    />
                  </svg>
                )}
              </ContributionGraphLegend>
            </ContributionGraphFooter>
          </ContributionGraph>
        ) : (
          <div className="flex h-55 items-center justify-center rounded-lg border border-dashed border-border/70 bg-neutral-200/30  text-center text-sm text-neutral-500 dark:text-neutral-400 dark:bg-neutral-950/30">
            Hodimlar presence loglari topilmadi.
          </div>
        )}
      </CardContent>
      {tooltip ? (
        <div
          className="pointer-events-none fixed z-80 max-w-65 rounded-xl border border-border/70 bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-xl backdrop-blur-2xl"
          style={{ left: tooltip.x + 12, top: tooltip.y + 12 }}
        >
          <p className="font-semibold">{formatTooltipDate(tooltip.date)}</p>
          <p className="mt-1 text-neutral-500 dark:text-neutral-400">
            Ishlagan: <span className="text-neutral-950 dark:text-neutral-50">{formatMinutes(tooltip.workMinutes)}</span>
          </p>
          <p className="mt-1 text-neutral-500 dark:text-neutral-400">
            Pauzalar:{' '}
            <span className="text-neutral-950 dark:text-neutral-50">
              {tooltip.pauses.length > 0 ? tooltip.pauses.join(', ') : "yo'q"}
            </span>
          </p>
        </div>
      ) : null}
    </Card>
  )
}

function formatMinutes(minutes: number): string {
  if (minutes <= 0) {
    return '0 soat'
  }

  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60

  if (hours === 0) {
    return `${remainingMinutes} daq`
  }

  return remainingMinutes > 0 ? `${hours} soat ${remainingMinutes} daq` : `${hours} soat`
}

function formatTooltipDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString('uz-UZ', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}
