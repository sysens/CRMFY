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
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatUzDate } from '@/lib/shared/uz-date'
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
  AWAY: 'Pauza',
  OFFLINE: 'Ishda emas',
}

const statusClassName: Record<EmployeePresenceHeatmapEmployee['status'], string> = {
  ONLINE: 'bg-emerald-400',
  AWAY: 'bg-yellow-400',
  OFFLINE: 'bg-neutral-500/40',
}

/** Heatmap ma'lumoti alohida endpointdan, widget ko'ringanda yuklanadi */
export function DashboardEmployeePresenceHeatmap({ branchId }: { branchId?: string }) {
  const { data, error, isLoading, mutate } = useEmployeePresenceHeatmap(branchId)

  const loadError = error ? (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-destructive">
      Ish vaqtini yuklab bo&apos;lmadi.
      <Button type="button" variant="outline" size="sm" disabled={isLoading} onClick={() => void mutate()}>
        Qayta urinish
      </Button>
    </div>
  ) : null

  // keepPreviousData: xatoda ekranda eski (yoki boshqa filial) ma'lumoti qoladi — bu haqda aytiladi
  if (data) {
    return (
      <div className="flex h-full flex-col gap-2">
        {loadError}
        <div className="min-h-0 flex-1">
          <EmployeePresenceHeatmapWidget data={data} />
        </div>
      </div>
    )
  }

  // Yuklanmagan ma'lumot "loglar topilmadi" bo'lib ko'rinmasin
  return (
    <Card className="h-full min-h-80 border-border/70 bg-neutral-50/85 p-5 font-mono text-neutral-950 shadow-sm dark:bg-neutral-900/65 dark:text-neutral-50">
      <CardTitle className="text-sm font-semibold">Xodim ish vaqti</CardTitle>
      {loadError ? (
        <div className="flex flex-1 items-center justify-center">{loadError}</div>
      ) : (
        <div role="status" className="flex flex-1 items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
          Yuklanmoqda...
        </div>
      )}
    </Card>
  )
}

export function EmployeePresenceHeatmapWidget({ data }: EmployeePresenceHeatmapWidgetProps) {
  const employees = React.useMemo(() => data?.employees ?? [], [data?.employees])
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(employees[0]?.userId ?? null)
  const [tooltip, setTooltip] = React.useState<HeatmapTooltipState | null>(null)

  const selectedEmployee = React.useMemo(
    () => employees.find((employee) => employee.userId === selectedUserId) ?? employees[0] ?? null,
    [employees, selectedUserId]
  )
  // Ro'yxat ish vaqti bo'yicha saralanadi: ko'rsatilgan xodim yangilanishda o'zidan o'zi almashmasin
  const selectedEmployeeId = selectedEmployee?.userId ?? null
  if (selectedEmployeeId !== selectedUserId) setSelectedUserId(selectedEmployeeId)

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
            <CardTitle className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Xodim ish vaqti</CardTitle>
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
                    <title>{`${level}-daraja`}</title>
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
            Xodimlar ish vaqti yozuvlari topilmadi.
          </div>
        )}
      </CardContent>
      {tooltip ? (
        <div
          className="pointer-events-none fixed z-80 max-w-65 rounded-xl border border-border/70 bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-xl backdrop-blur-2xl"
          // 272 = eng katta kenglik (max-w-65) + chetdan 12px: yil oxiridagi kunlarda ekrandan chiqib ketmasin
          style={{ left: Math.min(tooltip.x + 12, window.innerWidth - 272), top: tooltip.y + 12 }}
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
  return formatUzDate(`${date}T00:00:00`, { month: 'long', year: true })
}
