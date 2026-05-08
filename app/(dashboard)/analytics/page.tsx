"use client"

import { useCallback, useMemo } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts"
import { Download, RefreshCcw, TrendingUp, DollarSign, Zap, Activity } from "lucide-react"
import useSWR from "swr"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { escapeCsvCell } from "@/lib/shared/csv"
import { RoiMetrics } from "@/components/analytics/RoiMetrics"
import { CallAnalytics } from "@/components/analytics/CallAnalytics"
import { SalesFunnel } from "@/components/analytics/SalesFunnel"

interface RoiDataItem {
  source: string
  revenue: number
  spend: number
  profit: number
  roi: number
  dealCount: number
}

interface StageDealItem {
  id: string
  title: string
  daysInStage: number
}

interface StageStats {
  stageId: string
  stageName: string
  avgDaysInStage: number
  dealCount: number
  deals: StageDealItem[]
}

interface VelocityData {
  averageVelocityDays: number
  stageStats: StageStats[]
}

interface HeatmapDataItem {
  day: number
  hour: number
  count: number
}

interface LeadSourceDataItem {
  source: string
  leadCount: number
  dealCount: number
  percentage: number
}

interface RoiResponse {
  roiData: RoiDataItem[]
  leadSourceData: LeadSourceDataItem[]
  leadSourceMode: "lead" | "deal"
}

class AnalyticsFetchError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = "AnalyticsFetchError"
  }
}

function isAnalyticsFetchError(error: AnalyticsFetchError | undefined): error is AnalyticsFetchError {
  return error instanceof AnalyticsFetchError
}

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899"]
const WEEKDAYS = ["Dush", "Sesh", "Chor", "Pay", "Jum", "Shan", "Yak"]
const EMPTY_ROI_DATA: RoiDataItem[] = []
const EMPTY_LEAD_SOURCE_DATA: LeadSourceDataItem[] = []
const EMPTY_HEATMAP_DATA: HeatmapDataItem[] = []
const EMPTY_STAGE_STATS: StageStats[] = []

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
})

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: "Noma'lum xatolik" }))) as {
      error?: string
    }
    throw new AnalyticsFetchError(payload.error || `${url} so'rovida xatolik`, response.status)
  }
  return (await response.json()) as T
}

const fetchRoi = (url: string) => fetchJson<RoiResponse>(url)
const fetchVelocity = (url: string) => fetchJson<VelocityData>(url)
const fetchHeatmap = (url: string) => fetchJson<HeatmapDataItem[]>(url)

function toNumericValue(value: number | string | ReadonlyArray<number | string> | undefined): number {
  if (Array.isArray(value)) return Number(value[0] ?? 0)
  return Number(value ?? 0)
}

function formatUsd(value: number): string {
  return usdFormatter.format(Number.isFinite(value) ? value : 0)
}

function StageTooltip({
  active,
  payload,
  label,
}: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload as StageStats | undefined
  if (!row) return null

  const topDeals = row.deals.slice(0, 5)

  return (
    <div className="rounded-lg border bg-neutral-50/90 dark:bg-neutral-950/90 p-3 shadow-lg max-w-xs">
      <p className="font-semibold text-sm">{label}</p>
      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">O'rtacha vaqt: {row.avgDaysInStage.toFixed(1)} kun</p>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">Bitimlar soni: {row.dealCount}</p>
      {topDeals.length > 0 ? (
        <div className="mt-2 space-y-1">
          <p className="text-xs font-medium">Bitimlar:</p>
          {topDeals.map((deal) => (
            <p key={deal.id} className="text-xs text-neutral-500 dark:text-neutral-400 truncate" title={deal.title}>
              {deal.title} ({deal.daysInStage.toFixed(1)} kun)
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default function AnalyticsPage() {
  const userTimeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", [])
  const {
    data: roiResponse,
    isLoading: roiLoading,
    isValidating: roiValidating,
    error: roiError,
    mutate: refreshRoi,
  } = useSWR<RoiResponse, AnalyticsFetchError>("/api/analytics/roi", fetchRoi, {
    revalidateOnFocus: false,
  })

  const {
    data: velocityData,
    isLoading: velocityLoading,
    isValidating: velocityValidating,
    error: velocityError,
    mutate: refreshVelocity,
  } = useSWR<VelocityData, AnalyticsFetchError>("/api/analytics/sales-velocity", fetchVelocity, {
    revalidateOnFocus: false,
  })

  const {
    data: heatmapData = EMPTY_HEATMAP_DATA,
    isLoading: heatmapLoading,
    isValidating: heatmapValidating,
    error: heatmapError,
    mutate: refreshHeatmap,
  } = useSWR<HeatmapDataItem[], AnalyticsFetchError>(`/api/analytics/activity-heatmap?timeZone=${encodeURIComponent(userTimeZone)}`, fetchHeatmap, {
    revalidateOnFocus: false,
  })

  const roiData = useMemo(() => roiResponse?.roiData ?? EMPTY_ROI_DATA, [roiResponse?.roiData])
  const leadSourceData = useMemo(
    () => roiResponse?.leadSourceData ?? EMPTY_LEAD_SOURCE_DATA,
    [roiResponse?.leadSourceData]
  )
  const leadSourceMode = roiResponse?.leadSourceMode ?? "lead"
  const leadValueKey: "leadCount" | "dealCount" = leadSourceMode === "lead" ? "leadCount" : "dealCount"

  const totalRevenue = useMemo(() => roiData.reduce((acc, curr) => acc + curr.revenue, 0), [roiData])
  const totalSpend = useMemo(() => roiData.reduce((acc, curr) => acc + curr.spend, 0), [roiData])
  const totalProfit = useMemo(() => roiData.reduce((acc, curr) => acc + curr.profit, 0), [roiData])
  const totalWonDeals = useMemo(() => roiData.reduce((acc, curr) => acc + curr.dealCount, 0), [roiData])
  const overallRoi = totalSpend > 0 ? (totalProfit / totalSpend) * 100 : null

  const isInitialLoading =
    (roiLoading || velocityLoading || heatmapLoading) &&
    !roiResponse &&
    !velocityData &&
    heatmapData.length === 0

  const isRefreshing = roiValidating || velocityValidating || heatmapValidating
  const sourceErrors = [roiError, velocityError, heatmapError].filter(isAnalyticsFetchError)
  const allSourcesFailed =
    !roiResponse &&
    !velocityData &&
    heatmapData.length === 0 &&
    sourceErrors.length > 0
  const isForbidden =
    allSourcesFailed &&
    sourceErrors.every((error) => error.status === 401 || error.status === 403)
  const pageError = allSourcesFailed ? sourceErrors[0] ?? null : null
  const showRoiError = Boolean(roiError && !roiResponse)
  const showVelocityError = Boolean(velocityError && !velocityData)
  const showHeatmapError = Boolean(heatmapError && heatmapData.length === 0)

  const refreshAll = async () => {
    await Promise.all([refreshRoi(), refreshVelocity(), refreshHeatmap()])
  }

  const handleExport = useCallback(() => {
    const rows: Array<Array<number | string | null>> = [
      ['Bo\'lim', 'Nomi', 'Qiymat', 'Qo\'shimcha'],
      ['Umumiy', 'Jami daromad', totalRevenue, formatUsd(totalRevenue)],
      ['Umumiy', 'Jami xarajat', totalSpend, formatUsd(totalSpend)],
      ['Umumiy', 'Jami foyda', totalProfit, formatUsd(totalProfit)],
      ['Umumiy', 'Yutilgan bitimlar', totalWonDeals, null],
      ['Umumiy', 'ROI', overallRoi === null ? null : Number(overallRoi.toFixed(2)), overallRoi === null ? 'Hisoblanmadi' : `${overallRoi.toFixed(2)}%`],
      ...roiData.map((item) => ['ROI', item.source, item.roi, `${formatUsd(item.revenue)} / ${formatUsd(item.spend)}`]),
      ...leadSourceData.map((item) => ['Manba', item.source, item[leadValueKey], `${item.percentage.toFixed(1)}%`]),
      ...(velocityData?.stageStats ?? EMPTY_STAGE_STATS).map((item) => ['Bosqich', item.stageName, Number(item.avgDaysInStage.toFixed(2)), item.dealCount]),
      ...heatmapData.map((item) => ['Faollik', `${WEEKDAYS[item.day] ?? item.day} ${item.hour}:00`, item.count, null]),
    ]

    const csv = rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const dateStamp = new Date().toISOString().slice(0, 10)
    link.href = url
    link.download = `analytics-${dateStamp}.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast.success('Analitika eksport qilindi')
  }, [heatmapData, leadSourceData, leadValueKey, overallRoi, roiData, totalProfit, totalRevenue, totalSpend, totalWonDeals, velocityData?.stageStats])

  if (isInitialLoading) {
    return (
      <div className="space-y-8 p-8">
        <Card className="gap-0 rounded-xl border-border/70 shadow-sm">
          <CardContent className="space-y-6 pt-6">
            <div className="flex items-center justify-between">
              <Skeleton className="h-10 w-48" />
              <Skeleton className="h-10 w-32" />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-32 rounded-2xl" />
            </div>
          </CardContent>
        </Card>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Skeleton className="h-[400px] rounded-2xl" />
          <Skeleton className="h-[400px] rounded-2xl" />
          <Skeleton className="h-[400px] rounded-2xl" />
          <Skeleton className="h-[400px] rounded-2xl" />
        </div>
      </div>
    )
  }

  if (pageError) {
    return (
      <div className="space-y-6 p-8">
        <Card className="mx-auto max-w-2xl rounded-xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>{isForbidden ? "Ruxsat yo'q" : "Analitika yuklanmadi"}</CardTitle>
            <CardDescription>
              {isForbidden
                ? "Sizda ushbu bo'limni ko'rish huquqi yo'q."
                : pageError.message}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            {!isForbidden ? (
              <Button size="sm" onClick={refreshAll} disabled={isRefreshing}>
                <RefreshCcw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
                Qayta urinish
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-8 p-8">
      <Card className="gap-0 rounded-xl border-border/70 bg-neutral-50/80 dark:bg-neutral-900/60 shadow-sm">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg tracking-tight">Analitika va Hisobotlar</CardTitle>
                <Badge variant="secondary">
                  Live dashboard
                </Badge>
              </div>
              <CardDescription className="max-w-2xl">
                Savdo, ROI va operatsion holat.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-8 rounded-md px-3" onClick={refreshAll} disabled={isRefreshing}>
                <RefreshCcw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} /> Yangilash
              </Button>
              <Button size="sm" className="h-8 rounded-md px-3" onClick={handleExport}>
                <Download className="mr-2 h-4 w-4" /> Eksport
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-orange-500" /> Savdo tezligi
            </CardDescription>
            <CardTitle className="text-2xl">
              {showVelocityError ? '—' : `${velocityData?.averageVelocityDays?.toFixed(1) || 0} kun`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showVelocityError
                ? "Savdo tezligi ma'lumoti yuklanmadi"
                : "Bitimni yopish uchun ortacha vaqt"}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-green-500" /> Jami daromad
            </CardDescription>
            <CardTitle className="text-2xl">{showRoiError ? '—' : formatUsd(totalRevenue)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showRoiError ? "Daromad ma'lumoti yuklanmadi" : "Yutilgan bitimlardan"}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-yellow-500" /> ROI
            </CardDescription>
            <CardTitle className="text-2xl">
              {showRoiError ? '—' : overallRoi === null ? "Hisoblanmadi" : `${overallRoi.toFixed(0)}%`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showRoiError
                ? "ROI ma'lumoti yuklanmadi"
                : totalSpend > 0
                  ? "ROI = (Daromad - Xarajat) / Xarajat"
                  : "ROI uchun marketing xarajati kiritilishi kerak"}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-purple-500" /> Konversiya
            </CardDescription>
            <CardTitle className="text-2xl">{showRoiError ? '—' : `${totalWonDeals} ta yutilgan`}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showRoiError ? "Konversiya ma'lumoti yuklanmadi" : "Muvaffaqiyatli konversiyalar"}
            </p>
          </CardContent>
        </Card>
          </div>
        </CardContent>
      </Card>

      {/* ROI/ROAS/CAC Metrics */}
      <RoiMetrics />

      {/* Call Analytics & Sales Funnel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CallAnalytics />
        <SalesFunnel />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Manba bo'yicha marketing ROI</CardTitle>
            <CardDescription>
              Formula: ROI = (daromad - xarajat) / xarajat x 100. Agar manba topilmasa u &quot;To'g'ridan-to'g'ri&quot; deb belgilanadi.
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[350px]">
            {showRoiError ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                ROI ma&apos;lumoti yuklanmadi.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                <BarChart data={roiData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="source" />
                  <YAxis />
                  <Tooltip
                    formatter={(value: number | string | ReadonlyArray<number | string> | undefined) => [
                      formatUsd(toNumericValue(value)),
                      "",
                    ]}
                    contentStyle={{ borderRadius: "8px", border: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}
                  />
                  <Legend />
                  <Bar dataKey="revenue" name="Daromad" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="spend" name="Xarajat" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Bosqichdagi vaqt</CardTitle>
            <CardDescription>Bitimlar har bir bosqichda ortacha qancha vaqt turadi</CardDescription>
          </CardHeader>
          <CardContent className="h-[350px]">
            {showVelocityError ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                Bosqich statistikasi yuklanmadi.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                  <LineChart data={velocityData?.stageStats ?? EMPTY_STAGE_STATS}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="stageName" />
                  <YAxis />
                  <Tooltip content={<StageTooltip />} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="avgDaysInStage"
                    name="O'rtacha kun"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Lead manbalari</CardTitle>
            <CardDescription>
              {leadSourceMode === "lead"
                ? "Leadlar soni bo'yicha manbalar taqsimoti"
                : "Leadlar topilmagani uchun bitimlar bo'yicha fallback taqsimot"}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[350px] flex items-center justify-center">
            {showRoiError ? (
              <div className="text-sm text-neutral-500 dark:text-neutral-400">Lead manbalari ma&apos;lumoti yuklanmadi</div>
            ) : leadSourceData.length === 0 ? (
              <div className="text-sm text-neutral-500 dark:text-neutral-400">Lead manbalari bo'yicha ma'lumot yo'q</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                <PieChart>
                  <Pie
                    data={leadSourceData}
                    dataKey={leadValueKey}
                    nameKey="source"
                    cx="50%"
                    cy="50%"
                    outerRadius={100}
                    fill="#8884d8"
                  >
                    {leadSourceData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number | string | ReadonlyArray<number | string> | undefined) => {
                      const numeric = toNumericValue(value)
                      const unit = leadSourceMode === "lead" ? "lead" : "bitim"
                      return [`${numeric} ${unit}`, "Soni"]
                    }}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Faollik xaritasi</CardTitle>
            <CardDescription>Xabarlar va bitim faolligi uchun eng band vaqtlar (So'nggi 30 kun)</CardDescription>
          </CardHeader>
          <CardContent className="h-[350px]">
            {showHeatmapError ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                Faollik ma&apos;lumoti yuklanmadi.
              </div>
            ) : (() => {
              const maxCount = Math.max(...heatmapData.map((d) => d.count), 1)
              return (
                <div className="flex flex-col h-full">
                  <div className="flex-1 grid grid-rows-[repeat(24,1fr)] gap-[2px]">
                    {Array.from({ length: 24 }).map((_, hour) => (
                      <div key={hour} className="grid grid-cols-7 gap-[2px]">
                        {Array.from({ length: 7 }).map((_, day) => {
                          const count = heatmapData.find((d) => d.day === day && d.hour === hour)?.count || 0
                          const intensity = count / maxCount
                          return (
                            <div
                              key={day}
                              className="w-full h-full rounded-[2px] min-h-[8px]"
                              style={{
                                backgroundColor:
                                  count > 0
                                    ? `rgba(59, 130, 246, ${0.15 + intensity * 0.85})`
                                    : "hsl(var(--muted))",
                              }}
                              title={`${WEEKDAYS[day]}, ${hour}:00 - ${count} faollik`}
                            />
                          )
                        })}
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between mt-2 text-[10px] text-neutral-500 dark:text-neutral-400">
                    {WEEKDAYS.map((day) => (
                      <span key={day} className="flex-1 text-center">
                        {day}
                      </span>
                    ))}
                  </div>
                </div>
              )
            })()}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
