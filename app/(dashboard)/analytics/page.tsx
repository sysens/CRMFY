"use client"

import { useCallback, useMemo } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts"
import { Download, RefreshCcw, TrendingUp, DollarSign, Zap, Activity } from "lucide-react"
import useSWR, { useSWRConfig } from "swr"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { escapeCsvCell } from "@/lib/shared/csv"
import { RoiMetrics, type RoiMetricsSummary } from "@/components/analytics/RoiMetrics"
import { CallAnalytics } from "@/components/analytics/CallAnalytics"
import { SalesFunnel } from "@/components/analytics/SalesFunnel"
import { LoadError } from "@/components/analytics/LoadError"
import { MarketingSpendCard, SPEND_URL } from "@/components/analytics/MarketingSpendCard"
import {
  AnalyticsFetchError,
  fetchAnalyticsJson,
  formatAnalyticsMoney,
  isAnalyticsFetchError,
  otherCurrencyNote,
} from "@/components/analytics/analytics-client"
import { useWorkspaceSettings } from "@/lib/client/hooks/use-workspace-settings"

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
  /** null — davrda yutilgan bitim yo'q */
  averageVelocityDays: number | null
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
  metrics?: RoiMetricsSummary
  /** Pul summalari jamlangan valyuta (workspace asosiy valyutasi). */
  currency?: string
  otherCurrencyDealCount?: number
  otherCurrencySpendCount?: number
  /** false — xarajatga asoslangan ko'rsatkichlar bu foydalanuvchiga ko'rsatilmaydi. */
  spendVisible?: boolean
}

interface PermissionsResponse {
  permissions?: Record<string, Record<string, boolean>>
}

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899"]
const WEEKDAYS = ["Dush", "Sesh", "Chor", "Pay", "Jum", "Shan", "Yak"]
const EMPTY_ROI_DATA: RoiDataItem[] = []
const EMPTY_LEAD_SOURCE_DATA: LeadSourceDataItem[] = []
/** Recharts oynachasi doim oq fonli: qorong'i mavzuda oq yozuv ko'rinmay qoladi */
const CHART_TOOLTIP_STYLE = {
  borderRadius: "8px",
  border: "1px solid var(--border)",
  backgroundColor: "var(--popover)",
  color: "var(--popover-foreground)",
  boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
}
/** Recharts standarti (#666) qorong'i mavzuda o'qilmaydi */
const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12 }
const CHART_ERROR_CLASS = "flex h-full flex-col items-center justify-center text-center"
const EMPTY_HEATMAP_DATA: HeatmapDataItem[] = []
const EMPTY_STAGE_STATS: StageStats[] = []

const fetchRoi = (url: string) => fetchAnalyticsJson<RoiResponse>(url)
const fetchVelocity = (url: string) => fetchAnalyticsJson<VelocityData>(url)
const fetchHeatmap = (url: string) => fetchAnalyticsJson<HeatmapDataItem[]>(url)
const fetchPermissions = (url: string) => fetchAnalyticsJson<PermissionsResponse>(url)
const isAnalyticsKey = (key: unknown) => typeof key === "string" && key.startsWith("/api/analytics/")

function toNumericValue(value: number | string | ReadonlyArray<number | string> | undefined): number {
  if (Array.isArray(value)) return Number(value[0] ?? 0)
  return Number(value ?? 0)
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
      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">O'rtacha vaqt: {row.dealCount > 0 ? `${row.avgDaysInStage.toFixed(1)} kun` : '—'}</p>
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
  const { settings } = useWorkspaceSettings()
  const { mutate: mutateKeys } = useSWRConfig()
  const { data: permissionsData } = useSWR<PermissionsResponse, AnalyticsFetchError>(
    "/api/me/permissions",
    fetchPermissions,
    { revalidateOnFocus: false, shouldRetryOnError: false }
  )
  const canExport = Boolean(permissionsData?.permissions?.analytics?.export)
  const canEditSpend = Boolean(permissionsData?.permissions?.settings?.edit)
  const {
    data: roiResponse,
    isLoading: roiLoading,
    isValidating: roiValidating,
    error: roiError,
  } = useSWR<RoiResponse, AnalyticsFetchError>("/api/analytics/roi", fetchRoi, {
    revalidateOnFocus: false,
  })

  const {
    data: velocityData,
    isLoading: velocityLoading,
    isValidating: velocityValidating,
    error: velocityError,
  } = useSWR<VelocityData, AnalyticsFetchError>("/api/analytics/sales-velocity", fetchVelocity, {
    revalidateOnFocus: false,
  })

  const {
    data: heatmapData = EMPTY_HEATMAP_DATA,
    isLoading: heatmapLoading,
    isValidating: heatmapValidating,
    error: heatmapError,
  } = useSWR<HeatmapDataItem[], AnalyticsFetchError>("/api/analytics/activity-heatmap", fetchHeatmap, {
    revalidateOnFocus: false,
  })

  const roiData = useMemo(() => roiResponse?.roiData ?? EMPTY_ROI_DATA, [roiResponse?.roiData])
  const leadSourceData = useMemo(
    () => roiResponse?.leadSourceData ?? EMPTY_LEAD_SOURCE_DATA,
    [roiResponse?.leadSourceData]
  )
  const leadSourceMode = roiResponse?.leadSourceMode ?? "lead"
  const leadValueKey: "leadCount" | "dealCount" = leadSourceMode === "lead" ? "leadCount" : "dealCount"
  const leadUnit = leadSourceMode === "lead" ? "lid" : "bitim"

  // Server summalarni workspace asosiy valyutasida jamlaydi — formatlash ham shu valyutada.
  const currency = roiResponse?.currency ?? settings?.defaultCurrency ?? "USD"
  const spendVisible = roiResponse?.spendVisible !== false
  const formatMoney = useCallback((value: number) => formatAnalyticsMoney(value, currency), [currency])
  const revenueCurrencyNote = otherCurrencyNote(roiResponse?.otherCurrencyDealCount)

  const stageStats = velocityData?.stageStats ?? EMPTY_STAGE_STATS

  const totalRevenue = useMemo(() => roiData.reduce((acc, curr) => acc + curr.revenue, 0), [roiData])
  const totalSpend = useMemo(() => roiData.reduce((acc, curr) => acc + curr.spend, 0), [roiData])
  const totalProfit = useMemo(() => roiData.reduce((acc, curr) => acc + curr.profit, 0), [roiData])
  const totalWonDeals = useMemo(() => roiData.reduce((acc, curr) => acc + curr.dealCount, 0), [roiData])
  const overallRoi = spendVisible && totalSpend > 0 ? (totalProfit / totalSpend) * 100 : null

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

  // Voronka va qo'ng'iroqlar kartasi o'z so'rovini yuboradi — ular ham shu kalit bo'yicha yangilanadi.
  const refreshMetrics = async () => {
    await mutateKeys(isAnalyticsKey)
  }
  const refreshAll = async () => {
    await Promise.all([refreshMetrics(), mutateKeys(SPEND_URL)])
  }

  const handleExport = useCallback(() => {
    // Yuklanmagan bo'lim faylga nol bo'lib tushmasligi kerak.
    const missingSections = [
      roiResponse ? null : 'ROI va manbalar',
      velocityData ? null : 'Bosqichdagi vaqt',
      heatmapData === EMPTY_HEATMAP_DATA ? 'Faollik xaritasi' : null,
    ].filter((section): section is string => section !== null)

    const rows: Array<Array<number | string | null>> = [
      ['Bo\'lim', 'Nomi', 'Qiymat', 'Qo\'shimcha'],
      ...(roiResponse
        ? [
            ['Umumiy', 'Valyuta', currency, revenueCurrencyNote],
            ['Umumiy', 'Jami daromad', totalRevenue, formatMoney(totalRevenue)],
            ...(spendVisible
              ? [
                  ['Umumiy', 'Jami xarajat', totalSpend, formatMoney(totalSpend)],
                  ['Umumiy', 'Jami foyda', totalProfit, formatMoney(totalProfit)],
                ]
              : []),
            ['Umumiy', 'Yutilgan bitimlar', totalWonDeals, null],
            ['Umumiy', 'ROI', overallRoi === null ? null : Number(overallRoi.toFixed(2)), overallRoi === null ? 'Hisoblanmadi' : `${overallRoi.toFixed(2)}%`],
          ]
        : []),
      ...roiData.map((item) => [
        'ROI',
        item.source,
        spendVisible && item.spend > 0 ? item.roi : null,
        spendVisible ? `${formatMoney(item.revenue)} / ${formatMoney(item.spend)}` : formatMoney(item.revenue),
      ]),
      ...leadSourceData.map((item) => ['Manba', item.source, item[leadValueKey], `${item.percentage.toFixed(1)}%`]),
      ...(velocityData?.stageStats ?? EMPTY_STAGE_STATS).map((item) => ['Bosqich', item.stageName, Number(item.avgDaysInStage.toFixed(2)), item.dealCount]),
      ...heatmapData.map((item) => ['Faollik', `${WEEKDAYS[item.day] ?? item.day} ${item.hour}:00`, item.count, null]),
    ]

    const csv = rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\n')
    // BOM: usiz Excel faylni UTF-8 deb tanimaydi, kirill va o'zbek harflari buziladi
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    // sv-SE — mahalliy sana YYYY-MM-DD ko'rinishida (toISOString tunda kechagi kunni beradi)
    const dateStamp = new Date().toLocaleDateString('sv-SE')
    link.href = url
    link.download = `analytics-${dateStamp}.csv`
    link.click()
    URL.revokeObjectURL(url)
    if (missingSections.length > 0) {
      toast.warning(`Yuklanmagan bo'limlar faylga kirmadi: ${missingSections.join(', ')}`)
    } else {
      toast.success('Analitika eksport qilindi')
    }
  }, [currency, formatMoney, heatmapData, leadSourceData, leadValueKey, overallRoi, revenueCurrencyNote, roiData, roiResponse, spendVisible, totalProfit, totalRevenue, totalSpend, totalWonDeals, velocityData])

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
          <Skeleton className="h-100 rounded-2xl" />
          <Skeleton className="h-100 rounded-2xl" />
          <Skeleton className="h-100 rounded-2xl" />
          <Skeleton className="h-100 rounded-2xl" />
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
                <CardTitle className="text-lg tracking-tight"><h1>Analitika va Hisobotlar</h1></CardTitle>
                <Badge variant="secondary">
                  Jonli hisobot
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
              {canExport ? (
                <Button size="sm" className="h-8 rounded-md px-3" onClick={handleExport}>
                  <Download className="mr-2 h-4 w-4" /> Eksport
                </Button>
              ) : null}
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
              {velocityData?.averageVelocityDays == null ? '—' : `${velocityData.averageVelocityDays.toFixed(1)} kun`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showVelocityError
                ? "Savdo tezligi ma'lumoti yuklanmadi"
                : velocityData?.averageVelocityDays === null
                  ? "So'nggi 12 oyda yutilgan bitim yo'q"
                  : "Bitimni yopish uchun o'rtacha vaqt (so'nggi 12 oy)"}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-green-500" /> Jami daromad
            </CardDescription>
            <CardTitle className="text-2xl">{showRoiError ? '—' : formatMoney(totalRevenue)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showRoiError ? "Daromad ma'lumoti yuklanmadi" : "Yutilgan bitimlardan (so'nggi 12 oy)"}
            </p>
            {!showRoiError && revenueCurrencyNote ? (
              <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">{revenueCurrencyNote}</p>
            ) : null}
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
                : !spendVisible
                  ? "Marketing xarajatlari faqat to'liq ruxsatga ega foydalanuvchilarga ko'rinadi"
                  : totalSpend > 0
                    ? "ROI = (Daromad - Xarajat) / Xarajat"
                    : "ROI uchun marketing xarajati kiritilishi kerak"}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-purple-500" /> Yutilgan bitimlar
            </CardDescription>
            <CardTitle className="text-2xl">{showRoiError ? '—' : `${totalWonDeals} ta`}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {showRoiError ? "Yutilgan bitimlar soni yuklanmadi" : "So'nggi 12 oyda yutilgan"}
            </p>
          </CardContent>
        </Card>
          </div>
        </CardContent>
      </Card>

      {/* ROI/ROAS/CAC Metrics */}
      <RoiMetrics
        metrics={roiResponse?.metrics ?? null}
        currency={currency}
        spendVisible={spendVisible}
        isLoading={roiLoading}
        errorMessage={roiError?.message ?? null}
        onRetry={refreshAll}
      />

      {canEditSpend ? <MarketingSpendCard currency={currency} onChanged={refreshMetrics} /> : null}

      {/* Call Analytics & Sales Funnel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CallAnalytics />
        <SalesFunnel />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle><h2>Manba bo'yicha marketing ROI</h2></CardTitle>
            <CardDescription>
              {spendVisible
                ? "Formula: ROI = (daromad - xarajat) / xarajat x 100. Agar manba topilmasa u \"To'g'ridan-to'g'ri\" deb belgilanadi."
                : "Manbalar bo'yicha daromad. Marketing xarajatlari faqat to'liq ruxsatga ega foydalanuvchilarga ko'rinadi."}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-87.5">
            {showRoiError ? (
              <LoadError message="ROI ma'lumoti yuklanmadi." onRetry={refreshAll} isRetrying={isRefreshing} className={CHART_ERROR_CLASS} />
            ) : roiResponse && roiData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                Manbalar bo&apos;yicha ma&apos;lumot yo&apos;q
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                <BarChart
                  data={roiData}
                  role="img"
                  aria-label={`Manba bo'yicha marketing ROI. ${roiData
                    .map((item) => `${item.source}: daromad ${formatMoney(item.revenue)}${spendVisible ? `, xarajat ${formatMoney(item.spend)}` : ""}`)
                    .join("; ")}`}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="source" tick={AXIS_TICK} />
                  <YAxis tick={AXIS_TICK} />
                  <Tooltip
                    formatter={(
                      value: number | string | ReadonlyArray<number | string> | undefined,
                      name: number | string | undefined
                    ) => [formatMoney(toNumericValue(value)), name ?? ""]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                    cursor={{ fill: "var(--muted)" }}
                  />
                  <Legend />
                  <Bar dataKey="revenue" name="Daromad" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  {spendVisible ? (
                    <Bar dataKey="spend" name="Xarajat" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  ) : null}
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle><h2>Bosqichdagi vaqt</h2></CardTitle>
            <CardDescription>Ochiq bitimlar hozirgi bosqichida o&apos;rtacha necha kundan beri turibdi</CardDescription>
          </CardHeader>
          <CardContent className="h-87.5 overflow-y-auto">
            {showVelocityError ? (
              <LoadError message="Bosqich statistikasi yuklanmadi." onRetry={refreshAll} isRetrying={isRefreshing} className={CHART_ERROR_CLASS} />
            ) : velocityData && stageStats.every((stage) => stage.dealCount === 0) ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                Ochiq bitimlar yo&apos;q
              </div>
            ) : (
              // Balandlik bosqichlar soniga qarab o'sadi: aks holda nomlarning bir qismi ko'rinmaydi
              <ResponsiveContainer width="100%" height={Math.max(stageStats.length * 44 + 40, 310)} minWidth={1}>
                <BarChart
                  layout="vertical"
                  data={stageStats}
                  margin={{ right: 24 }}
                  role="img"
                  aria-label={`Bosqichdagi vaqt. ${stageStats
                    .map((stage) => `${stage.stageName}: ${stage.dealCount > 0 ? `${stage.avgDaysInStage.toFixed(1)} kun` : "bitim yo'q"}`)
                    .join("; ")}`}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                  <XAxis type="number" unit=" kun" tick={AXIS_TICK} />
                  <YAxis type="category" dataKey="stageName" width={130} interval={0} tick={AXIS_TICK} />
                  <Tooltip content={<StageTooltip />} cursor={{ fill: "var(--muted)" }} />
                  <Bar dataKey="avgDaysInStage" name="O'rtacha kun" fill="#8b5cf6" radius={[0, 4, 4, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle><h2>Lid manbalari</h2></CardTitle>
            <CardDescription>
              {leadSourceMode === "lead"
                ? "Lidlar soni bo'yicha manbalar taqsimoti"
                : "Lidlar topilmagani uchun bitimlar bo'yicha taqsimot"}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-87.5 flex items-center justify-center">
            {showRoiError ? (
              <LoadError message="Lid manbalari ma'lumoti yuklanmadi." onRetry={refreshAll} isRetrying={isRefreshing} className={CHART_ERROR_CLASS} />
            ) : leadSourceData.length === 0 ? (
              <div className="text-sm text-neutral-500 dark:text-neutral-400">Lid manbalari bo'yicha ma'lumot yo'q</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                <PieChart
                  role="img"
                  aria-label={`Lid manbalari. ${leadSourceData
                    .map((item) => `${item.source}: ${item[leadValueKey]} ${leadUnit}`)
                    .join("; ")}`}
                >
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
                    contentStyle={CHART_TOOLTIP_STYLE}
                    formatter={(
                      value: number | string | ReadonlyArray<number | string> | undefined,
                      name: number | string | undefined
                    ) => {
                      const numeric = toNumericValue(value)
                      return [`${numeric} ${leadUnit}`, name ?? ""]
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
            <CardTitle><h2>Faollik xaritasi</h2></CardTitle>
            <CardDescription>Xabarlar va bitim faolligi uchun eng band vaqtlar (So'nggi 30 kun)</CardDescription>
          </CardHeader>
          <CardContent className="h-87.5">
            {showHeatmapError ? (
              <LoadError message="Faollik ma'lumoti yuklanmadi." onRetry={refreshAll} isRetrying={isRefreshing} className={CHART_ERROR_CLASS} />
            ) : (() => {
              const peak = heatmapData.reduce<HeatmapDataItem | null>((top, cell) => (cell.count > (top?.count ?? 0) ? cell : top), null)
              const maxCount = peak?.count ?? 1
              return (
                <div
                  className="flex flex-col h-full"
                  role="img"
                  aria-label={`Faollik xaritasi, so'nggi 30 kun. ${peak ? `Eng faol vaqt: ${WEEKDAYS[peak.day]}, ${peak.hour}:00 - ${peak.count} faollik` : "Faollik yo'q"}`}
                >
                  <div className="flex-1 grid grid-rows-[repeat(24,1fr)] gap-0.5">
                    {Array.from({ length: 24 }).map((_, hour) => (
                      <div key={hour} className="grid grid-cols-[2rem_repeat(7,minmax(0,1fr))] gap-0.5">
                        {/* Har 6-soatda yorliq: usiz qator qaysi soat ekani faqat sichqoncha bilan bilinadi */}
                        <span className="text-[10px] leading-none text-neutral-500 dark:text-neutral-400">
                          {hour % 6 === 0 ? `${hour}:00` : null}
                        </span>
                        {Array.from({ length: 7 }).map((_, day) => {
                          const count = heatmapData.find((d) => d.day === day && d.hour === hour)?.count || 0
                          const intensity = count / maxCount
                          return (
                            <div
                              key={day}
                              className="w-full h-full rounded-[2px] min-h-2"
                              style={{
                                backgroundColor:
                                  count > 0
                                    ? `rgba(59, 130, 246, ${0.15 + intensity * 0.85})`
                                    : "var(--muted)",
                              }}
                              title={`${WEEKDAYS[day]}, ${hour}:00 - ${count} faollik`}
                            />
                          )
                        })}
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between mt-2 pl-8 text-[10px] text-neutral-500 dark:text-neutral-400">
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
