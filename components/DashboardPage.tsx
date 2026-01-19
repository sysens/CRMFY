'use client';

import dynamic from 'next/dynamic';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Briefcase, Loader2, AlertCircle, RefreshCw, BarChart3, Target, Calendar as CalendarIcon } from 'lucide-react';
import { IntegrationStatusAlerts } from '@/components/IntegrationStatusAlerts';
import { 
  StatCard, 
  ManagerListCard, 
  SimpleStatCard,
    RecentActivityCard,
    TopDealsCard,
    UnsortedLeadsCard,
    TargetVsActualCard,
    DealDurationCard
  } from '@/components/DashboardWidgets';


// Dynamic imports for charts
const SourcesChart = dynamic(() => import('@/components/DashboardCharts').then(m => m.SourcesChart), { 
  ssr: false, 
  loading: () => <div className="h-[200px] flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div> 
});
const ForecastChart = dynamic(() => import('@/components/DashboardCharts').then(m => m.ForecastChart), { 
  ssr: false, 
  loading: () => <div className="h-[200px] flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div> 
});
const FunnelChart = dynamic(() => import('@/components/DashboardCharts').then(m => m.FunnelChart), { 
  ssr: false, 
  loading: () => <div className="h-[200px] flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div> 
});

import { 
  DndContext, 
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { DashboardPersonalization, DashboardWidgetConfig } from './DashboardPersonalization';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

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
  name: string;
  value: number;
}

interface PriorityStats {
  priority: string;
  count: number;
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
}

interface DashboardStatsResponse {
  pipelines: PipelineStats[];
  allPipelines: { id: string; name: string }[];
  allBranches: { id: string; name: string }[];
  tasks: TaskStats;
  managers: ManagerStats[];
  leadSources: SourceStats[];
  forecast: ForecastPoint[];
  branches: BranchStats[];
  priorityStats: PriorityStats[];
  errorStats: ErrorStats;
  wonValueCents: number;
  wonValueTrend: number;
  totalOpenValueCents: number;
  totalOpenCount: number;
  totalOpenCountTrend: number;
  winRate: number;
  unsortedCount: number;
  avgDealDurationDays: number;
  targetStats: TargetStats | null;
  topDeals: any[];
  recentActivities: any[];
}

const DEFAULT_CONFIG: DashboardWidgetConfig[] = [
  { id: 'row1_stats', label: 'Asosiy statistika', visible: true },
  { id: 'target_vs_actual', label: 'Reja va Haqiqat', visible: true },
  { id: 'deal_duration', label: 'O\'rtacha ariza muddati', visible: true },
  { id: 'conversion_funnel', label: 'Konversiya voronkasi', visible: true },
  { id: 'pipeline_distribution', label: 'Voronkalar bo\'yicha taqsimot', visible: true },
  { id: 'lead_sources', label: 'Talaba manbalari', visible: true },
  { id: 'top_deals', label: 'Eng yaxshi arizalar', visible: true },
  { id: 'sales_activity', label: 'Arizalar faolligi', visible: true },
  { id: 'manager_performance', label: 'Menejerlar samaradorligi', visible: true },
  { id: 'branch_performance', label: 'Filiallar samaradorligi', visible: true },
  { id: 'recent_activity', label: 'Oxirgi harakatlar', visible: true },
  { id: 'automation_health', label: 'Avtomatizatsiya holati', visible: true },
  { id: 'bottom_stats', label: 'Pastki tezkor statistika', visible: true },
];

const periodLabelMap: Record<string, string> = {
  today: 'kechagiga nisbatan',
  yesterday: 'oldingi kunga nisbatan',
  last7days: 'oxirgi 7 kunga nisbatan',
  thisMonth: 'o\'tgan oyga nisbatan',
  lastMonth: 'oldingi oyga nisbatan',
  thisYear: 'o\'tgan yilga nisbatan',
  custom: 'tanlangan davr uchun',
  all: ''
};

interface SortableWidgetProps {
  id: string;
  className?: string;
  children: React.ReactNode;
}

function SortableWidget({ id, className, children }: SortableWidgetProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 1,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} className={cn("relative group", className)}>
      <div 
        {...listeners} 
        className="absolute top-2 right-2 p-1 bg-secondary/50 rounded opacity-0 group-hover:opacity-100 cursor-grab active:cursor-grabbing z-20 transition-opacity"
        title="O'rnini almashtirish"
      >
        <RefreshCw size={12} className="text-muted-foreground" />
      </div>
      {children}
    </div>
  );
}

const WIDGET_SPANS: Record<string, string> = {
  row1_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
  conversion_funnel: 'col-span-2 md:col-span-1 lg:col-span-6',
  pipeline_distribution: 'col-span-2 md:col-span-1 lg:col-span-6',
  lead_sources: 'col-span-2 md:col-span-1 lg:col-span-3',
  top_deals: 'col-span-2 md:col-span-1 lg:col-span-4',
  sales_activity: 'col-span-2 md:col-span-2 lg:col-span-8',
  manager_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  branch_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  recent_activity: 'col-span-2 md:col-span-1 lg:col-span-3',
  target_vs_actual: 'col-span-2 md:col-span-2 lg:col-span-6',
  deal_duration: 'col-span-1 md:col-span-1 lg:col-span-3',
    automation_health: 'col-span-2 md:col-span-2 lg:col-span-12',
    bottom_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
  };

export default function DashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pipelineId, setPipelineId] = useState<string>('all');
  const [branchId, setBranchId] = useState<string>('all');
  const [period, setPeriod] = useState<string>('last7days');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [config, setConfig] = useState<DashboardWidgetConfig[]>([]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const fetchConfig = async () => {
    try {
      const res = await fetch('/api/me/dashboard-config');
      if (res.ok) {
        const data = await res.json();
        if (data.layout && data.layout.length > 0) {
          setConfig(data.layout);
        } else {
          setConfig(DEFAULT_CONFIG);
        }
      }
    } catch (error) {
      console.error('Failed to fetch dashboard config:', error);
      setConfig(DEFAULT_CONFIG);
    }
  };

  const saveConfig = async (newConfig: DashboardWidgetConfig[]) => {
    try {
      const res = await fetch('/api/me/dashboard-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: newConfig }),
      });
      if (res.ok) {
        setConfig(newConfig);
        toast.success('Dashboard ko\'rinishi saqlandi');
      }
    } catch (error) {
      toast.error('Dashboard ko\'rinishini saqlashda xatolik');
    }
  };

  const requestIdRef = useRef(0);

  const fetchStats = useCallback(async () => {
    const currentRequestId = ++requestIdRef.current;
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (pipelineId !== 'all') params.append('pipelineId', pipelineId);
      if (branchId !== 'all') params.append('branchId', branchId);
      params.append('period', period);
      if (period === 'custom') {
        if (startDate) params.append('startDate', startDate);
        if (endDate) params.append('endDate', endDate);
      }
      params.append('tzOffsetMinutes', new Date().getTimezoneOffset().toString());

      const response = await fetch(`/api/dashboard/stats?${params.toString()}`);
      if (response.ok && currentRequestId === requestIdRef.current) {
        const data = await response.json();
        setStats(data);
      }
    } catch (error) {
      console.error('Failed to fetch dashboard stats:', error);
    } finally {
      if (currentRequestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [pipelineId, branchId, period, startDate, endDate]);

  const fetchStatsRef = useRef(fetchStats);
  
  useEffect(() => {
    fetchStatsRef.current = fetchStats;
  }, [fetchStats]);

  useEffect(() => {
    fetchConfig();
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // Pusher real-time updates
  useEffect(() => {
    // Pusher subscription is handled by useDashboardRealtime hook
    // Import and use: useDashboardRealtime(workspaceId, fetchStats)
    // For now, we'll use polling as fallback
    const intervalId = setInterval(() => {
      fetchStatsRef.current()
    }, 60000) // Poll every 60 seconds

    return () => {
      clearInterval(intervalId)
    }
  }, []);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setConfig((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id);
        const newIndex = items.findIndex((item) => item.id === over.id);
        const newConfig = arrayMove(items, oldIndex, newIndex);
        saveConfig(newConfig);
        return newConfig;
      });
    }
  };

  if (isLoading && !stats) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const totalDealsValue = stats?.totalOpenValueCents ?? 0;
  const totalDealsCount = stats?.totalOpenCount ?? 0;
  
  const colors = ['var(--primary)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
  const sourceChartData = (stats?.pipelines ?? []).map((p, i) => ({
    name: p?.pipelineName ?? 'Noma\'lum',
    value: p?.dealCount ?? 0,
    fill: colors[i % colors.length]
  }));

  const leadSourceChartData = (stats?.leadSources ?? []).slice(0, 5).map((s, i) => ({
    name: s?.name ?? 'Noma\'lum',
    value: s?.dealCount ?? 0,
    fill: colors[i % colors.length]
  }));

  const selectedPipelineStats = pipelineId !== 'all' 
    ? stats?.pipelines?.find(p => p.pipelineId === pipelineId)
    : stats?.pipelines?.[0];
  
  const funnelData = (selectedPipelineStats?.stages ?? []).map(s => ({
    stageId: s?.stageId ?? '',
    stageName: s?.stageName ?? 'Noma\'lum',
    count: s?.count ?? 0,
    stageColor: s?.stageColor ?? '#888',
    conversionRate: s?.conversionRate,
    dropOffRate: s?.dropOffRate
  }));


  const navigateToDeals = (filters: any) => {
    const params = new URLSearchParams();
    if (pipelineId !== 'all') params.append('pipelineId', pipelineId);
    if (branchId !== 'all') params.append('branchId', branchId);
    
    if (period === 'custom') {
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);
    } else if (period !== 'all') {
      // For presets, we might want to calculate the date on the client or handle it on the server
      // For now, let's just pass the period if the DealsBoard supports it (it doesn't yet, it supports explicit dates)
    }

    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.append(key, String(value));
    });

    router.push(`/deals?${params.toString()}`);
  };

  const renderWidget = (id: string) => {
    switch (id) {
      case 'row1_stats':
        return (
<div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-2 sm:gap-4 md:gap-6">
              <StatCard 
                  title="MUVAFFAQIYATLI ARIZALAR"
                  value={`$${(stats?.wonValueCents ? stats.wonValueCents / 100 : 0).toLocaleString()}`}
                  trendValue={stats?.wonValueTrend}
                  trendPeriod={periodLabelMap[period]}
                  textColor="text-green-500"
                  subtextLineColor="bg-green-500/30"
                  onClick={() => navigateToDeals({ showClosed: 'true' })}
                />
                <StatCard 
                  title="YANGI ARIZALAR"
                  value={totalDealsCount.toLocaleString()}
                  subtitle={`$${(totalDealsValue / 100).toLocaleString()}`}
                  trendValue={stats?.totalOpenCountTrend}
                  trendPeriod={periodLabelMap[period]}
                  textColor="text-primary"
                  subtextLineColor="bg-primary/20"
                  onClick={() => navigateToDeals({})}
                />
              <UnsortedLeadsCard count={stats?.unsortedCount || 0} onClick={() => navigateToDeals({ isUnsorted: 'true' })} />
              <SimpleStatCard title="QABUL DARAJASI" value={`${Math.round(stats?.winRate || 0)}%`} icon={Target} />
            </div>
        );
        case 'conversion_funnel':
          return (
            <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 min-h-[280px] sm:min-h-[320px]">
              <CardContent className="p-3 sm:p-5 flex flex-col h-full">
                <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 sm:mb-4">Konversiya voronkasi</h3>
                <div className="flex-1 min-h-0">
                  <FunnelChart data={funnelData} onClickStage={(stageId) => navigateToDeals({ stageId, showClosed: 'true' })} />
                </div>
              </CardContent>
            </Card>
          );

      case 'pipeline_distribution':
          return (
            <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 flex flex-col min-h-[260px] sm:min-h-[300px]">
              <CardContent className="p-3 sm:p-5 h-full flex flex-col">
                <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 sm:mb-4">Voronkalar bo'yicha taqsimot</h3>
                <div className="flex-1 relative h-[200px] sm:h-[240px]">
                  <SourcesChart data={sourceChartData} />
                </div>
              </CardContent>
            </Card>
          );
        case 'lead_sources':
          return (
            <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 flex flex-col min-h-[260px] sm:min-h-[300px]">
              <CardContent className="p-3 sm:p-5 h-full flex flex-col">
                <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 sm:mb-4">Talaba manbalari</h3>
                <div className="flex-1 relative h-[200px] sm:h-[240px]">
                  <SourcesChart data={leadSourceChartData} />
                </div>
              </CardContent>
            </Card>
          );
      case 'top_deals':
        return (
           <TopDealsCard deals={stats?.topDeals || []} onClickDeal={(id) => navigateToDeals({ id })} />
        );
      case 'sales_activity':
        return (
          <Card className="border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 h-full">
             <CardContent className="p-4 sm:p-6">
                <div className="flex flex-col sm:flex-row justify-between items-start gap-2 mb-4 sm:mb-6">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-foreground tracking-tight">Arizalar faolligi</h3>
                    <p className="text-xs sm:text-sm text-muted-foreground">Oxirgi 7 kun ichida arizalar yaratish tendentsiyasi</p>
                  </div>
                  <div className="text-left sm:text-right">
                    <span className="text-xl sm:text-2xl font-black text-primary tracking-tighter">${(totalDealsValue / 100).toLocaleString()}</span>
                    <div className="text-[9px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-widest">jami voronka</div>
                  </div>
                </div>
                <div className="h-[180px] sm:h-[220px] w-full">
                    <ForecastChart data={stats?.forecast ?? []} />
                  </div>
             </CardContent>
          </Card>
        );
        case 'manager_performance':
          return (
            <ManagerListCard managers={stats?.managers || []} onClickManager={(ownerId) => navigateToDeals({ ownerId, showClosed: 'true' })} />
          );

      case 'branch_performance':
          const branchWonValues = (stats?.branches ?? []).map(b => b?.wonValueCents ?? 0);
          const maxBranchWonValue = branchWonValues.length > 0 ? Math.max(...branchWonValues) : 1;
          return (
            <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200">
              <CardContent className="p-6">
                <div className="flex items-center gap-2 mb-4 text-muted-foreground">
                  <BarChart3 size={18} />
                  <h3 className="font-bold text-xs uppercase tracking-wider">Filiallar samaradorligi</h3>
                </div>
                <div className="space-y-4">
                  {(stats?.branches ?? []).slice(0, 5).map((branch) => {
                    const wonValueCents = branch?.wonValueCents ?? 0;
                    const percentage = maxBranchWonValue > 0 ? (wonValueCents / maxBranchWonValue) * 100 : 0;
                    return (
                      <div key={branch?.id ?? Math.random()} className="space-y-1">
                        <div className="flex justify-between text-xs font-bold">
                          <span>{branch?.name ?? 'Noma\'lum'}</span>
                          <span className="text-primary">${(wonValueCents / 100).toLocaleString()} yutildi</span>
                        </div>
                        <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden">
                          <div 
                            className="bg-primary h-full transition-all duration-500" 
                            style={{ width: `${Math.min(100, percentage)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {(!stats?.branches || stats.branches.length === 0) && (
                    <div className="text-sm text-muted-foreground text-center py-4 italic">Filiallar topilmadi</div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        case 'recent_activity':
          return (
            <RecentActivityCard activities={stats?.recentActivities || []} />
          );
        case 'target_vs_actual':
          return (
            <TargetVsActualCard stats={stats?.targetStats || null} />
          );
        case 'deal_duration':
          return (
            <DealDurationCard avgDays={stats?.avgDealDurationDays || 0} />
          );
        case 'automation_health':
          const errorCount = stats?.errorStats?.count ?? 0;
          const recentErrors = stats?.errorStats?.recentErrors ?? [];
          return (
            <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200">
              <CardContent className="p-6">
                <div className="flex justify-between items-center mb-4">
                  <div className="flex items-center gap-2 text-muted-foreground">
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
                  {recentErrors.map(error => (
                    <div key={error?.id ?? Math.random()} className="flex items-start gap-2 p-2 rounded-lg bg-secondary/30 text-[11px]">
                      <span className="font-bold uppercase text-primary min-w-[60px]">{error?.provider ?? 'Noma\'lum'}</span>
                      <span className="text-muted-foreground line-clamp-1 flex-1">{error?.message ?? ''}</span>
                    </div>
                  ))}
                  {recentErrors.length === 0 && (
                    <div className="text-sm text-muted-foreground text-center py-4 italic">Yaqinda avtomatizatsiya xatoliklari kuzatilmadi</div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        case 'bottom_stats':
          return (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-6">
              <SimpleStatCard title="QABUL DARAJASI" value={`${Math.round(stats?.winRate ?? 0)}%`} icon={Target} />
              <SimpleStatCard title="MUDDATI O'TGAN" value={(stats?.tasks?.overdueCount ?? 0).toString()} icon={AlertCircle} />
              <SimpleStatCard title="BUGUN" value={(stats?.tasks?.todayCount ?? 0).toString()} icon={RefreshCw} />
              <SimpleStatCard title="KUTILMOQDA" value={(stats?.tasks?.totalPendingCount ?? 0).toString()} icon={Briefcase} />
            </div>
          );
      default:
        return null;
    }
  };

  return (
      <div className="space-y-6">
        <IntegrationStatusAlerts />
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex flex-wrap gap-3 items-center">
            <Select value={period} onValueChange={setPeriod}>
              <SelectTrigger className="w-[140px] font-bold">
                <SelectValue placeholder="Davr" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Bugun</SelectItem>
                <SelectItem value="yesterday">Kecha</SelectItem>
                <SelectItem value="last7days">Oxirgi 7 kun</SelectItem>
                <SelectItem value="thisMonth">Shu oy</SelectItem>
                <SelectItem value="lastMonth">O'tgan oy</SelectItem>
                <SelectItem value="thisYear">Shu yil</SelectItem>
                <SelectItem value="custom">Erkin davr</SelectItem>
                <SelectItem value="all">Barcha vaqt</SelectItem>
              </SelectContent>
            </Select>

            {period === 'custom' && (
              <div className="flex items-center gap-2 bg-card p-1 rounded-md border border-border animate-in fade-in slide-in-from-left-2 duration-200">
                <Input 
                  type="date" 
                  value={startDate} 
                  onChange={(e) => setStartDate(e.target.value)} 
                  className="h-8 w-[130px] text-xs border-none focus-visible:ring-0" 
                />
                <span className="text-muted-foreground">-</span>
                <Input 
                  type="date" 
                  value={endDate} 
                  onChange={(e) => setEndDate(e.target.value)} 
                  className="h-8 w-[130px] text-xs border-none focus-visible:ring-0" 
                />
                <CalendarIcon size={14} className="text-muted-foreground mr-1" />
              </div>
            )}
  
              <Select value={pipelineId} onValueChange={setPipelineId}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Barcha voronkalar" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Barcha voronkalar</SelectItem>
                  {(stats?.allPipelines ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
    
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Barcha filiallar" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Barcha filiallar</SelectItem>
                  {(stats?.allBranches ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <DashboardPersonalization config={config} onSave={saveConfig} />
            <Button variant="outline" size="sm" onClick={fetchStats} disabled={isLoading} className="font-bold">
              <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
              Yangilash
            </Button>
          </div>
        </div>

      <DndContext 
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext 
          items={config.filter(c => c.visible).map(c => c.id)}
          strategy={rectSortingStrategy}
        >
            <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4 md:gap-6">
              {config.filter(c => c.visible).map(c => (
                <SortableWidget key={c.id} id={c.id} className={WIDGET_SPANS[c.id]}>
                  {renderWidget(c.id)}
                </SortableWidget>
              ))}
            </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
