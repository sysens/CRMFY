export interface StageStats {
  stageId: string
  stageName: string
  stageColor: string
  stageOrder: number
  count: number
  totalValueCents: number
  conversionRate?: number
  dropOffRate?: number
}

export interface PipelineStats {
  pipelineId: string
  pipelineName: string
  totalValueCents: number
  dealCount: number
  stages: StageStats[]
}

export interface TaskStats {
  overdueCount: number
  todayCount: number
  tomorrowCount: number
  totalPendingCount: number
}

export interface TaskCalendarItem {
  id: string
  title: string
  dueAt: string
  /** Muddat workspace timezone'ida: "YYYY-MM-DD HH:mm" */
  dueAtLocal: string
  isDone: boolean
  createdAt: string
}

export interface TaskCalendarStats {
  year: number
  monthIndex: number
  tasks: TaskCalendarItem[]
}

export interface ManagerStats {
  /** Mas'ulsiz bitimlar qatorida — bo'sh satr */
  id: string
  name: string
  dealCount: number
  totalValueCents: number
}

export interface BranchStats {
  id: string
  name: string
  dealCount: number
  totalValueCents: number
  wonValueCents: number
}

export interface SourceStats {
  /** Manbasiz bitimlar qatorida — bo'sh satr */
  id: string
  name: string
  dealCount: number
  totalValueCents: number
}

export interface ForecastPoint {
  date?: string
  name: string
  value: number
  won?: number
}

export interface PriorityStats {
  priority: string
  count: number
}

export interface ErrorStats {
  count: number
  recentErrors: { id: string; message: string; provider: string; createdAt: string }[]
}

export interface TargetStats {
  targetCents: number
  actualCents: number
  fulfillment: number
  period: string
  /** Rejaning o'z sanalari (YYYY-MM-DD) — tanlangan davrdan farq qilishi mumkin */
  startDate: string
  endDate: string
  /** `actual` hali kelmagan kunlarda null */
  chartData?: { date: string; actual: number | null; target: number }[]
  performers?: {
    userId: string
    name: string
    roleLabel: string
    actualCents: number
    targetCents: number
    fulfillment: number
    sharePercent: number
    /** Shaxsiy reja davri asosiy rejanikidan farq qilsa: `fulfillment` shu davr bo'yicha */
    targetPeriod?: string
  }[]
}

export interface EmployeePresenceHeatmapDay {
  date: string
  count: number
  level: number
  pauses: EmployeePresencePauseInterval[]
}

export interface EmployeePresencePauseInterval {
  from: string
  minutes: number
  to: string
}

export interface EmployeePresenceHeatmapEmployee {
  userId: string
  name: string
  status: 'ONLINE' | 'AWAY' | 'OFFLINE'
  totalMinutes: number
  activities: EmployeePresenceHeatmapDay[]
}

export interface EmployeePresenceHeatmapStats {
  year: number
  employees: EmployeePresenceHeatmapEmployee[]
}

export interface TopDeal {
  id: string
  pipelineId: string
  name: string
  valueCents: number
  currency?: string
  contactName: string
  stageName: string
  leadSourceSlug?: string | null
  leadSourceName?: string | null
}

export interface RecentActivity {
  id: string
  action: string
  entityType: string
  entityId: string
  details: unknown
  createdAt: Date
  user: { name: string }
}

/**
 * /api/dashboard/stats javobi. Vazifalar kalendari va xodimlar heatmap'i
 * alohida endpointlardan yuklanadi (useDashboardWidgetData).
 */
export interface DashboardStatsResponse {
  pipelines: PipelineStats[]
  allPipelines: { id: string; name: string }[]
  allBranches: { id: string; name: string }[]
  tasks: TaskStats
  managers: ManagerStats[]
  leadSources: SourceStats[]
  forecast: ForecastPoint[]
  branches: BranchStats[]
  priorityStats: PriorityStats[]
  wonCount: number
  wonCountTrend: number
  /** Faqat `currency` valyutasidagi bitimlar summasi */
  wonValueCents: number
  wonValueTrend: number
  /** Faqat `currency` valyutasidagi ochiq bitimlar summasi */
  totalOpenValueCents: number
  totalOpenCount: number
  /** Davrda yaratilgan barcha bitimlar (keyin yopilganlari ham) */
  createdCount: number
  createdCountTrend: number
  createdValueCents: number
  winRate: number
  avgDealDurationDays: number
  targetStats: TargetStats | null
  topDeals: TopDeal[]
  /** Workspace asosiy valyutasi (pul summalari shu valyutada) */
  currency?: string
  /** Summaga qo'shilmagan, boshqa valyutadagi yaratilgan/yutilgan bitimlar soni */
  otherCurrencyCreatedCount?: number
  otherCurrencyWonCount?: number
}

export interface DashboardWidgetConfig {
  id: string
  label: string
  visible: boolean
}

export const DEFAULT_CONFIG: DashboardWidgetConfig[] = [
  { id: 'row1_stats', label: 'Asosiy statistika', visible: true },
  { id: 'target_vs_actual', label: 'Reja va Haqiqat', visible: true },
  { id: 'sales_activity', label: 'Bitimlar faolligi', visible: true },
  { id: 'conversion_funnel', label: 'Konversiya voronkasi', visible: true },
  { id: 'employee_presence_heatmap', label: 'Xodim ish vaqti', visible: true },
  { id: 'task_calendar', label: 'Vazifalar kalendari', visible: true },
  { id: 'top_deals', label: 'Eng yaxshi bitimlar', visible: true },
  { id: 'manager_performance', label: 'Menejerlar samaradorligi', visible: true },
  { id: 'branch_performance', label: 'Filiallar samaradorligi', visible: true },
]

export const PERIOD_LABEL_MAP: Record<string, string> = {
  today: 'kechagiga nisbatan',
  yesterday: 'oldingi kunga nisbatan',
  last7days: 'oldingi 7 kunga nisbatan',
  thisMonth: 'o\'tgan oyga nisbatan',
  lastMonth: 'oldingi oyga nisbatan',
  thisYear: 'o\'tgan yilga nisbatan',
  custom: 'tanlangan davr uchun',
  all: ''
}

export const WIDGET_SPANS: Record<string, string> = {
  row1_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
  conversion_funnel: 'col-span-2 md:col-span-1 lg:col-span-6',
  employee_presence_heatmap: 'col-span-2 md:col-span-1 lg:col-span-6',
  pipeline_distribution: 'col-span-2 md:col-span-1 lg:col-span-6',
  lead_sources: 'col-span-2 md:col-span-1 lg:col-span-3',
  task_calendar: 'col-span-2 md:col-span-1 lg:col-span-4',
  top_deals: 'col-span-2 md:col-span-1 lg:col-span-5',
  sales_activity: 'col-span-2 md:col-span-2 lg:col-span-8',
  manager_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  branch_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  target_vs_actual: 'col-span-2 md:col-span-2 lg:col-span-4',
}
