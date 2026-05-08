'use client';

import React, { useCallback, useRef } from 'react';
import { Briefcase, AlertCircle, RefreshCw } from 'lucide-react';
import { SimpleStatCard } from '@/components/DashboardWidgets';
import { Card, CardContent } from '@/components/ui/card';

interface StageStats {
  stageId: string;
  stageName: string;
  stageColor: string;
  stageOrder: number;
  count: number;
  totalValueCents: number;
  conversionRate?: number;
  dropOffRate?: number;
}

interface PipelineStats {
  pipelineId: string;
  pipelineName: string;
  totalValueCents: number;
  dealCount: number;
  stages: StageStats[];
}

interface TaskStats {
  overdueCount: number;
  todayCount: number;
  tomorrowCount: number;
  totalPendingCount: number;
}

interface TaskCalendarItem {
  id: string;
  title: string;
  dueAt: string;
  isDone: boolean;
  createdAt: string;
}

interface TaskCalendarStats {
  year: number;
  monthIndex: number;
  tasks: TaskCalendarItem[];
}

interface ManagerStats {
  id: string;
  name: string;
  dealCount: number;
  totalValueCents: number;
}

interface BranchStats {
  id: string;
  name: string;
  dealCount: number;
  totalValueCents: number;
  wonValueCents: number;
}

interface SourceStats {
  id: string;
  name: string;
  dealCount: number;
  totalValueCents: number;
}

interface ForecastPoint {
  date?: string;
  name: string;
  value: number;
  won?: number;
}

interface ErrorStats {
  count: number;
  recentErrors: { id: string; message: string; provider: string; createdAt: string }[];
}

interface TargetStats {
  targetCents: number;
  actualCents: number;
  fulfillment: number;
  period: string;
  chartData?: { date: string; actual: number; target: number }[];
  performers?: {
    userId: string;
    name: string;
    roleLabel: string;
    actualCents: number;
    targetCents: number;
    fulfillment: number;
    sharePercent: number;
  }[];
}

export interface DashboardStatsResponse {
  pipelines: PipelineStats[];
  allPipelines: { id: string; name: string }[];
  allBranches: { id: string; name: string }[];
  tasks: TaskStats;
  taskCalendar: TaskCalendarStats;
  managers: ManagerStats[];
  leadSources: SourceStats[];
  forecast: ForecastPoint[];
  branches: BranchStats[];
  priorityStats: { priority: string; count: number }[];
  errorStats: ErrorStats;
  wonCount: number;
  wonCountTrend: number;
  wonValueCents: number;
  wonValueTrend: number;
  totalOpenValueCents: number;
  totalOpenCount: number;
  totalOpenCountTrend: number;
  winRate: number;
  avgDealDurationDays: number;
  targetStats: TargetStats | null;
  topDeals: unknown[];
  recentActivities: unknown[];
}

export interface DashboardWidgetConfig {
  id: string;
  label: string;
  visible: boolean;
}

export const DEFAULT_CONFIG: DashboardWidgetConfig[] = [
  { id: 'row1_stats', label: 'Asosiy statistika', visible: true },
  { id: 'target_vs_actual', label: 'Reja va Haqiqat', visible: true },
  { id: 'sales_activity', label: 'Bitimlar faolligi', visible: true },
  { id: 'deal_duration', label: 'O\'rtacha bitim muddati', visible: true },
  { id: 'conversion_funnel', label: 'Konversiya voronkasi', visible: true },
  { id: 'task_calendar', label: 'Vazifalar calendari', visible: true },
  { id: 'top_deals', label: 'Eng yaxshi bitimlar', visible: true },
  { id: 'manager_performance', label: 'Menejerlar samaradorligi', visible: true },
  { id: 'branch_performance', label: 'Filiallar samaradorligi', visible: true },
  { id: 'recent_activity', label: 'Oxirgi harakatlar', visible: true },
  { id: 'automation_health', label: 'Avtomatizatsiya holati', visible: true },
];

export const PERIOD_LABEL_MAP: Record<string, string> = {
  today: 'kechagiga nisbatan',
  yesterday: 'oldingi kunga nisbatan',
  last7days: 'oxirgi 7 kunga nisbatan',
  thisMonth: 'o\'tgan oyga nisbatan',
  lastMonth: 'oldingi oyga nisbatan',
  thisYear: 'o\'tgan yilga nisbatan',
  custom: 'tanlangan davr uchun',
  all: ''
};

export const WIDGET_SPANS: Record<string, string> = {
  row1_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
  conversion_funnel: 'col-span-2 md:col-span-1 lg:col-span-6',
  pipeline_distribution: 'col-span-2 md:col-span-1 lg:col-span-6',
  lead_sources: 'col-span-2 md:col-span-1 lg:col-span-3',
  task_calendar: 'col-span-2 md:col-span-1 lg:col-span-4',
  top_deals: 'col-span-2 md:col-span-1 lg:col-span-5',
  sales_activity: 'col-span-2 md:col-span-2 lg:col-span-8',
  manager_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  branch_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  recent_activity: 'col-span-2 md:col-span-1 lg:col-span-3',
  target_vs_actual: 'col-span-2 md:col-span-2 lg:col-span-4',
  deal_duration: 'col-span-1 md:col-span-1 lg:col-span-3',
  automation_health: 'col-span-2 md:col-span-2 lg:col-span-12',
};

export function useDashboardStats(filters: {
  pipelineId: string;
  branchId: string;
  period: string;
  startDate: string;
  endDate: string;
}) {
  const requestIdRef = useRef(0);

  const fetchStats = useCallback(async (): Promise<DashboardStatsResponse | null> => {
    const currentRequestId = ++requestIdRef.current;

    const params = new URLSearchParams();
    if (filters.pipelineId !== 'all') params.append('pipelineId', filters.pipelineId);
    if (filters.branchId !== 'all') params.append('branchId', filters.branchId);
    params.append('period', filters.period);
    if (filters.period === 'custom') {
      if (filters.startDate) params.append('startDate', filters.startDate);
      if (filters.endDate) params.append('endDate', filters.endDate);
    }
    params.append('tzOffsetMinutes', new Date().getTimezoneOffset().toString());

    const response = await fetch(`/api/dashboard/stats?${params.toString()}`);
    if (response.ok && currentRequestId === requestIdRef.current) {
      return response.json();
    }
    return null;
  }, [filters.pipelineId, filters.branchId, filters.period, filters.startDate, filters.endDate]);

  return { fetchStats };
}

export function BottomStatsWidget({ stats }: { stats: DashboardStatsResponse | null }) {
  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
      <SimpleStatCard title="MUDDATI O'TGAN" value={(stats?.tasks?.overdueCount ?? 0).toString()} icon={AlertCircle} />
      <SimpleStatCard title="BUGUN" value={(stats?.tasks?.todayCount ?? 0).toString()} icon={RefreshCw} />
      <SimpleStatCard title="KUTILMOQDA" value={(stats?.tasks?.totalPendingCount ?? 0).toString()} icon={Briefcase} />
    </div>
  );
}

export function AutomationHealthWidget({ stats }: { stats: DashboardStatsResponse | null }) {
  const errorCount = stats?.errorStats?.count ?? 0;
  const recentErrors = stats?.errorStats?.recentErrors ?? [];

  return (
    <Card className="h-full border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-6">
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
            <AlertCircle size={18} />
            <h3 className="font-bold text-xs uppercase tracking-wider">Avtomatizatsiya holati</h3>
          </div>
          {errorCount > 0 ? (
            <span className="text-[10px] font-bold bg-destructive/10 text-destructive px-2 py-0.5 rounded-full uppercase animate-pulse">
              {errorCount} xatoliklar
            </span>
          ) : (
            <span className="text-[10px] font-bold bg-green-500/10 text-green-500 px-2 py-0.5 rounded-full uppercase">
              Sog'lom
            </span>
          )}
        </div>
        <div className="space-y-2">
          {recentErrors.map((error, index) => (
            <div key={error?.id ?? `automation-error-${index}`} className="flex items-start gap-2 p-2 rounded-lg bg-secondary/30 text-[11px]">
              <span className="font-bold uppercase text-orange-500 min-w-[60px]">{error?.provider ?? 'Noma\'lum'}</span>
              <span className="text-neutral-500 dark:text-neutral-400 line-clamp-1 flex-1">{error?.message ?? ''}</span>
            </div>
          ))}
          {recentErrors.length === 0 && (
            <div className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-4 italic">Yaqinda avtomatizatsiya xatoliklari kuzatilmadi</div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function BranchPerformanceWidget({
  stats,
  navigateToDeals: _navigateToDeals
}: {
  stats: DashboardStatsResponse | null;
  navigateToDeals: (filters: Record<string, string>) => void;
}) {
  const branchWonValues = (stats?.branches ?? []).map(b => b?.wonValueCents ?? 0);
  const maxBranchWonValue = branchWonValues.length > 0 ? Math.max(...branchWonValues) : 1;

  return (
    <Card className="h-full border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-4 text-neutral-500 dark:text-neutral-400">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>
          <h3 className="font-bold text-xs uppercase tracking-wider">Filiallar samaradorligi</h3>
        </div>
        <div className="space-y-4">
          {(stats?.branches ?? []).slice(0, 5).map((branch, index) => {
            const wonValueCents = branch?.wonValueCents ?? 0;
            const percentage = maxBranchWonValue > 0 ? (wonValueCents / maxBranchWonValue) * 100 : 0;
            return (
              <div key={branch?.id ?? `branch-performance-${index}`} className="space-y-1">
                <div className="flex justify-between text-xs font-bold">
                  <span>{branch?.name ?? 'Noma\'lum'}</span>
                  <span className="text-orange-500">${(wonValueCents / 100).toLocaleString()} yutildi</span>
                </div>
                <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-orange-500 h-full transition-all duration-500"
                    style={{ width: `${Math.min(100, percentage)}%` }}
                  />
                </div>
              </div>
            );
          })}
          {(!stats?.branches || stats.branches.length === 0) && (
            <div className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-4 italic">Filiallar topilmadi</div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
