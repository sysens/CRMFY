'use client';

import React, { useEffect, useMemo, useRef, useCallback, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { GripHorizontal, RefreshCw } from 'lucide-react';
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DashboardBackgroundGalleryModal } from './dashboard/DashboardBackgroundGalleryModal';
import { DashboardPersonalization } from './DashboardPersonalization';
import { DashboardFilters } from './dashboard/DashboardFilters';
import { useDashboardData } from './dashboard/hooks/useDashboardData';
import { useDashboardConfig } from './dashboard/hooks/useDashboardConfig';
import { useDashboardRealtime } from './dashboard/hooks/useDashboardRealtime';
import { renderWidget, WIDGET_SPANS } from './dashboard/WidgetRegistry';
import { DashboardSkeleton } from './dashboard/DashboardSkeleton';
import { buildWidgetDragAccessibility } from './dashboard/widget-drag-accessibility';
import type { DashboardWidgetConfig, PipelineStats } from './dashboard/types';
import { api } from '@/lib/client/api';
import { cn } from '@/lib/utils';

interface SortableWidgetProps {
  id: string;
  label: string;
  className?: string;
  children: React.ReactNode;
}

function SortableWidget({ id, label, className, children }: SortableWidgetProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id });

  const style = {
    // Translate: Transform balandligi boshqa blok ustidan o'tayotganda mazmunni cho'zib yoki siqib qo'yadi
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 1,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className={cn("relative group", className)}>
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        // Yuqori chekka o'rtasida turadi: burchakda karta tugmalarining ustini yopardi
        className="absolute -top-3 left-1/2 -translate-x-1/2 p-1 bg-secondary rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 cursor-grab active:cursor-grabbing z-20 touch-none transition-opacity"
        title="O'rnini almashtirish"
        aria-label={`${label}: o'rnini almashtirish`}
      >
        <GripHorizontal size={16} className="text-neutral-500 dark:text-neutral-400" />
      </button>
      {children}
    </div>
  );
}

interface DashboardPageProps {
  /** false: bitimlar bo'limiga huquq yo'q, unga olib boradigan tugmalar ko'rsatilmaydi */
  canOpenDeals?: boolean;
}

export default function DashboardPage({ canOpenDeals = true }: DashboardPageProps) {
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
      // router.replace server javobini kutadi: ketma-ket ikki filtr tanlansa, ikkinchisi birinchisini o'chirib yuborardi
      const params = new URLSearchParams(window.location.search);
      updater(params);
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
    },
    [pathname]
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

  const [pipelineChoice, setPipelineChoice] = useState<{
    filters: Record<string, string>;
    pipelines: PipelineStats[];
  } | null>(null);

  // DnD sensors
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const dragAccessibility = useMemo(() => buildWidgetDragAccessibility(config), [config]);

  // Fetch config on mount
  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  // Polling for real-time updates
  const refreshRef = useRef(refresh);
  const pendingSaveRef = useRef<{
    timer: NodeJS.Timeout;
    newConfig: DashboardWidgetConfig[];
    previousConfig: DashboardWidgetConfig[];
  } | null>(null);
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
    if (!stats) return

    // O'chirilgan voronka yoki filial tanlangan bo'lib qolsa, dashboard sababsiz nol ko'rsatardi
    const pipelineMissing = pipelineId !== 'all' && !stats.allPipelines.some((pipeline) => pipeline.id === pipelineId)
    const branchMissing = branchId !== 'all' && !stats.allBranches.some((branch) => branch.id === branchId)
    if (!pipelineMissing && !branchMissing) return

    updateUrlParams((params) => {
      if (pipelineMissing) params.delete('pipelineId')
      if (branchMissing) params.delete('branchId')
    })
  }, [branchId, pipelineId, stats, updateUrlParams])

  // Sahifadan chiqishda kutilayotgan tartib yo'qolmasin
  useEffect(() => {
    return () => {
      const pending = pendingSaveRef.current;
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingSaveRef.current = null;
      void saveConfigSilently(pending.newConfig);
    };
  }, [saveConfigSilently]);

  // Statistika bilan birga alohida yuklanadigan vidjetlar (kalendar, ish vaqti) ham yangilanadi
  const { mutate: globalMutate } = useSWRConfig();
  useDashboardRealtime(workspaceId, () => {
    void globalMutate((key) => typeof key === 'string' && key.startsWith('/api/dashboard/'));
  });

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

      const previousConfig = pendingSaveRef.current?.previousConfig ?? config;
      const newConfig = arrayMove(config, oldIndex, newIndex);
      setConfig(newConfig);

      if (pendingSaveRef.current) {
        clearTimeout(pendingSaveRef.current.timer);
      }
      const timer = setTimeout(() => {
        pendingSaveRef.current = null;
        void (async () => {
          const saved = await saveConfigSilently(newConfig);
          if (!saved) {
            // Saqlash davomida tartib yana o'zgargan bo'lsa, yangi tartib bosib ketilmaydi
            setConfig((current) => (current === newConfig ? previousConfig : current));
            sileo.error({
              title: "Ish stoli tartibi saqlanmadi",
              description: "Oldingi holat tiklandi.",
              position: 'top-center',
            });
          }
        })();
      }, 350);
      pendingSaveRef.current = { timer, newConfig, previousConfig };
    }
  };

  // Navigation helper
  const navigateToDeals = (filters: Record<string, string>) => {
    if (filters.id) {
      // Bitta bitim havolasi: davr va filial filtri taxtadagi qolgan bitimlarni yashirib qo'yardi
      router.push(`/deals?${new URLSearchParams(filters).toString()}`);
      return;
    }

    if (pipelineId !== 'all') {
      openDealsBoard(pipelineId, filters);
      return;
    }

    // `dealCount` — davrda yaratilgan bitimlar soni; yopilgan sana bo'yicha filtrda u hech narsani istisno qilmaydi
    const pipelines = stats?.pipelines ?? [];
    const candidates = filters.dateField === 'createdAt' ? pipelines.filter((pipeline) => pipeline.dealCount > 0) : pipelines;
    if (candidates.length > 1) {
      setPipelineChoice({ filters, pipelines: candidates });
      return;
    }
    openDealsBoard(candidates[0]?.pipelineId ?? stats?.allPipelines[0]?.id, filters);
  };

  const openDealsBoard = (targetPipelineId: string | undefined, filters: Record<string, string>) => {
    const params = new URLSearchParams();
    if (targetPipelineId) params.append('pipelineId', targetPipelineId);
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
      description: "Ish stoli standart tartib bilan ko'rsatilmoqda.",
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
    // Sana hali tanlanayotgan bo'lsa ogohlantirish bezovta qiladi — filtr yonidagi izoh yetarli
    if (!validationError || !startDate || !endDate) {
      validationNotificationRef.current = null;
      return;
    }

    if (validationNotificationRef.current === validationError) return;
    validationNotificationRef.current = validationError;
    sileo.warning({
      title: "Davr noto'g'ri tanlangan",
      description: validationError,
      position: 'top-center',
    });
  }, [endDate, startDate, validationError]);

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
          <div className="flex items-center gap-2">
            <DashboardBackgroundGalleryModal />
            <DashboardPersonalization config={config} onSave={saveConfig} />
          </div>
        </div>

        <Card className="border-border/70 bg-neutral-50 dark:bg-neutral-900 shadow-sm">
          <CardContent className="flex flex-col items-start gap-3 p-6">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
                {validationError ? "Erkin davr to'liq tanlanmagan" : "Ish stoli ma'lumotlarini yuklab bo'lmadi"}
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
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
          <DashboardBackgroundGalleryModal />
          <DashboardPersonalization config={config} onSave={saveConfig} />
        </div>
      </div>

      {visibleConfig.length === 0 ? (
        <p className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Barcha vidjetlar yashirilgan. &quot;Moslashtirish&quot; orqali qaytaring.
        </p>
      ) : null}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={dragAccessibility}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={visibleConfig.map(c => c.id)}
          strategy={rectSortingStrategy}
        >
          <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-12 gap-2 mb-0">
            {visibleConfig.map(c => (
              <SortableWidget key={c.id} id={c.id} label={c.label} className={WIDGET_SPANS[c.id]}>
                {renderWidget(c.id, { stats, period, pipelineId, branchId, userDisplayName, navigateToDeals: canOpenDeals ? navigateToDeals : undefined })}
              </SortableWidget>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <Dialog open={pipelineChoice !== null} onOpenChange={(open) => !open && setPipelineChoice(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Voronkani tanlang</DialogTitle>
            <DialogDescription>
              Ish stolidagi son barcha voronkalar bo&apos;yicha, bitimlar sahifasi esa bitta voronkani ko&apos;rsatadi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {pipelineChoice?.pipelines.map((pipeline) => (
              <Button
                key={pipeline.pipelineId}
                variant="outline"
                className="shrink-0 justify-start"
                onClick={() => openDealsBoard(pipeline.pipelineId, pipelineChoice.filters)}
              >
                <span className="truncate">{pipeline.pipelineName}</span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
