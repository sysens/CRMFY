'use client';

import React, { useEffect, useRef, useCallback } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import useSWR from 'swr';
import { RefreshCw } from 'lucide-react';
import { sileo } from 'sileo';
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

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DashboardPersonalization } from './DashboardPersonalization';
import { DashboardFilters } from './dashboard/DashboardFilters';
import { useDashboardData } from './dashboard/hooks/useDashboardData';
import { useDashboardConfig } from './dashboard/hooks/useDashboardConfig';
import { useDashboardRealtime } from './dashboard/hooks/useDashboardRealtime';
import { renderWidget, WIDGET_SPANS } from './dashboard/WidgetRegistry';
import { DashboardSkeleton } from './dashboard/DashboardSkeleton';
import { api } from '@/lib/client/api';
import { cn } from '@/lib/utils';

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

export default function DashboardPage() {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const searchParams = useSearchParams();
  const urlPipelineId = searchParams?.get('pipelineId') ?? 'all';
  const urlBranchId = searchParams?.get('branchId') ?? 'all';
  const urlPeriod = searchParams?.get('period') ?? 'last7days';
  const urlStartDate = searchParams?.get('startDate') ?? '';
  const urlEndDate = searchParams?.get('endDate') ?? '';
  const pipelineId = urlPipelineId;
  const branchId = urlBranchId;
  const period = urlPeriod;
  const startDate = urlStartDate;
  const endDate = urlEndDate;

  const updateUrlParams = useCallback(
    (updater: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams?.toString() ?? '');
      updater(params);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const setPipelineId = useCallback(
    (id: string) => {
      updateUrlParams((params) => {
        if (id === 'all') params.delete('pipelineId');
        else params.set('pipelineId', id);
      });
    },
    [updateUrlParams]
  );
  const setBranchId = useCallback(
    (id: string) => {
      updateUrlParams((params) => {
        if (id === 'all') params.delete('branchId');
        else params.set('branchId', id);
      });
    },
    [updateUrlParams]
  );
  const setPeriod = useCallback(
    (p: string) => {
      updateUrlParams((params) => {
        params.set('period', p);
        if (p !== 'custom') {
          params.delete('startDate');
          params.delete('endDate');
        }
      });
    },
    [updateUrlParams]
  );

  const setCustomStartDate = useCallback(
    (value: string) => {
      if (period !== 'custom') return;
      updateUrlParams((params) => {
        if (value) params.set('startDate', value);
        else params.delete('startDate');
      });
    },
    [period, updateUrlParams]
  );

  const setCustomEndDate = useCallback(
    (value: string) => {
      if (period !== 'custom') return;
      updateUrlParams((params) => {
        if (value) params.set('endDate', value);
        else params.delete('endDate');
      });
    },
    [period, updateUrlParams]
  );

  // Custom hooks
  const {
    stats,
    error: dashboardError,
    validationError,
    hasStaleData,
    isLoading,
    refresh,
  } = useDashboardData({
    pipelineId, branchId, period, startDate, endDate
  });
  const { config, setConfig, configError, fetchConfig, saveConfig, saveConfigSilently } = useDashboardConfig();
  const { data: meData } = useSWR<{
    user?: { name?: string | null; email?: string | null }
    workspace?: { id: string }
  }>(
    '/api/me',
    (url: string) => api.request<{
      user?: { name?: string | null; email?: string | null }
      workspace?: { id: string }
    }>(url),
    { revalidateOnFocus: false }
  );
  const workspaceId = meData?.workspace?.id;
  const userDisplayName = meData?.user?.name?.trim() || meData?.user?.email?.trim() || 'CRMFY USER'

  // DnD sensors
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Fetch config on mount
  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  // Polling for real-time updates
  const refreshRef = useRef(refresh);
  const dragSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const staleNotificationRef = useRef<string | null>(null);
  const configNotificationRef = useRef<string | null>(null);
  const validationNotificationRef = useRef<string | null>(null);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    const intervalId = setInterval(() => refreshRef.current(), 60000);
    return () => clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!stats || pipelineId === 'all') {
      return
    }

    const pipelineStillExists = stats.allPipelines.some((pipeline) => pipeline.id === pipelineId)
    if (!pipelineStillExists) {
      setPipelineId('all')
    }
  }, [pipelineId, setPipelineId, stats])

  useEffect(() => {
    return () => {
      if (dragSaveTimeoutRef.current) {
        clearTimeout(dragSaveTimeoutRef.current);
        dragSaveTimeoutRef.current = null;
      }
    };
  }, []);

  useDashboardRealtime(workspaceId, refresh);

  useEffect(() => {
    if (!hasStaleData || !dashboardError) {
      staleNotificationRef.current = null;
      return;
    }

    const message = `Yangi filtr uchun ma'lumot yuklanmadi. Oldingi qiymatlar ko'rsatilmoqda. ${dashboardError.message}`;
    if (staleNotificationRef.current === message) {
      return;
    }

    staleNotificationRef.current = message;
    sileo.warning({
      title: "Ma'lumot yuklanmadi",
      description: message,
      position: 'top-center',
    });
  }, [dashboardError, hasStaleData]);

  // Drag and drop handler
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = config.findIndex((item) => item.id === active.id);
      const newIndex = config.findIndex((item) => item.id === over.id);
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) {
        return;
      }

      const previousConfig = config;
      const newConfig = arrayMove(config, oldIndex, newIndex);
      setConfig(newConfig);

      if (dragSaveTimeoutRef.current) {
        clearTimeout(dragSaveTimeoutRef.current);
      }
      dragSaveTimeoutRef.current = setTimeout(() => {
        dragSaveTimeoutRef.current = null;
        void (async () => {
          const saved = await saveConfigSilently(newConfig);
          if (!saved) {
            setConfig(previousConfig);
            sileo.error({
              title: "Dashboard tartibi saqlanmadi",
              description: "Oldingi holat tiklandi.",
              position: 'top-center',
            });
          }
        })();
      }, 350);
    }
  };

  // Navigation helper
  const navigateToDeals = (filters: Record<string, string>) => {
    const params = new URLSearchParams();
    const effectivePipelineId =
      pipelineId !== 'all'
        ? pipelineId
        : stats?.pipelines.find((pipeline) => pipeline.dealCount > 0)?.pipelineId
          ?? stats?.allPipelines[0]?.id

    if (effectivePipelineId) params.append('pipelineId', effectivePipelineId);
    if (branchId !== 'all') params.append('branchId', branchId);
    if (period !== 'all') params.append('period', period);
    params.append('tzOffsetMinutes', new Date().getTimezoneOffset().toString());
    if (period === 'custom') {
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);
    }
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.append(key, String(value));
    });
    router.push(`/deals?${params.toString()}`);
  };

  useEffect(() => {
    if (!configError) {
      configNotificationRef.current = null;
      return;
    }

    if (configNotificationRef.current === configError) return;
    configNotificationRef.current = configError;
    sileo.warning({
      title: configError,
      description: "Dashboard standart tartib bilan ko'rsatilmoqda.",
      position: 'top-center',
      button: {
        title: 'Qayta urinish',
        onClick: () => {
          void fetchConfig();
        },
      },
    });
  }, [configError, fetchConfig]);

  useEffect(() => {
    if (!validationError) {
      validationNotificationRef.current = null;
      return;
    }

    if (validationNotificationRef.current === validationError) return;
    validationNotificationRef.current = validationError;
    sileo.warning({
      title: "Filtr to'liq emas",
      description: validationError,
      position: 'top-center',
    });
  }, [validationError]);

  // Loading state — task sahifasidagi kabi skeleton
  if (isLoading && !stats) {
    return <DashboardSkeleton />;
  }

  if (!isLoading && !stats) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <DashboardFilters
            period={period}
            setPeriod={setPeriod}
            pipelineId={pipelineId}
            setPipelineId={setPipelineId}
            branchId={branchId}
            setBranchId={setBranchId}
            startDate={startDate}
            setStartDate={setCustomStartDate}
            endDate={endDate}
            setEndDate={setCustomEndDate}
            validationError={validationError}
            allPipelines={[]}
            allBranches={[]}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={refresh}
            disabled={Boolean(validationError)}
            className="h-9 rounded-xl border-border/70 bg-card/65 font-bold shadow-sm backdrop-blur-xl hover:bg-card/80"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Yangilash
          </Button>
        </div>

        <Card className="border-border/70 bg-card shadow-sm">
          <CardContent className="flex flex-col items-start gap-3 p-6">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">
                {validationError ? "Erkin davr to‘liq tanlanmagan" : "Dashboard ma'lumotlarini yuklab bo'lmadi"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {validationError ?? "Statistikani olishda xatolik yuz berdi. Qayta urinib ko'ring."}
              </p>
            </div>
            {!validationError ? (
              <Button variant="outline" size="sm" onClick={refresh}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Qayta urinish
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Hide branch widgets when workspace has no branches
  const hasBranches = (stats?.allBranches?.length ?? 0) > 0
  const visibleConfig = config
    .filter((c) => c.visible)
    .filter((c) => !(c.id === 'branch_performance' && !hasBranches))

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <DashboardFilters
            period={period}
            setPeriod={setPeriod}
            pipelineId={pipelineId}
            setPipelineId={setPipelineId}
            branchId={branchId}
            setBranchId={setBranchId}
            startDate={startDate}
            setStartDate={setCustomStartDate}
            endDate={endDate}
            setEndDate={setCustomEndDate}
            validationError={validationError}
            allPipelines={stats?.allPipelines ?? []}
            allBranches={stats?.allBranches ?? []}
          />

        <div className="flex items-center gap-2">
          <DashboardPersonalization config={config} onSave={saveConfig} />
          <Button
            variant="outline"
            size="sm"
            onClick={refresh}
            disabled={isLoading}
            className="h-9 rounded-xl border-border/70 bg-card/65 font-bold shadow-sm backdrop-blur-xl hover:bg-card/80"
          >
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
          items={visibleConfig.map(c => c.id)}
          strategy={rectSortingStrategy}
        >
          <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-12 gap-2 mb-0">
            {visibleConfig.map(c => (
              <SortableWidget key={c.id} id={c.id} className={WIDGET_SPANS[c.id]}>
                {renderWidget(c.id, { stats, period, pipelineId, userDisplayName, navigateToDeals })}
              </SortableWidget>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
