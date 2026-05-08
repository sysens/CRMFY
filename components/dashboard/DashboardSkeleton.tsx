'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const glassCardClassName =
  'overflow-hidden rounded-2xl border border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-900/65'

export function DashboardSkeleton() {
  return (
    <div className="space-y-2">
      <DashboardFiltersSkeleton />

      <div className="grid grid-cols-2 gap-2 md:grid-cols-2 lg:grid-cols-12">
        <StatsRowSkeleton />
        <SalesTargetSkeleton />
        <SalesActivitySkeleton />
        <ConversionGridSkeleton />
        <PresenceHeatmapSkeleton />
        <TaskCalendarSkeleton />
        <TopDealsSkeleton />
        <ManagerDistributionSkeleton />
      </div>
    </div>
  )
}

function DashboardFiltersSkeleton() {
  return (
    <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
      <div className="flex flex-wrap items-center gap-2">
        {[140, 180, 180].map((width, index) => (
          <Skeleton className="h-8 rounded-lg" key={`${width}-${index}`} style={{ width }} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="h-8 w-36 rounded-lg" />
        <Skeleton className="h-8 w-28 rounded-lg" />
      </div>
    </div>
  )
}

function StatsRowSkeleton() {
  return (
    <div className="col-span-2 flex w-full flex-col gap-3 lg:col-span-12 xl:flex-row xl:items-start">
      <div className="h-[260px] w-full max-w-[420px]">
        <div className="grid h-full grid-cols-2 grid-rows-2 gap-3">
          {[1, 2, 3, 4].map((item) => (
            <div className={cn(glassCardClassName, 'rounded-[24px] p-4')} key={item}>
              <div className="flex items-start justify-between">
                <Skeleton className="h-8 w-8 rounded-xl" />
                <Skeleton className="h-7 w-7 rounded-full" />
              </div>
              <Skeleton className="mt-6 h-3 w-28" />
              <Skeleton className="mt-3 h-6 w-16" />
              <Skeleton className="mt-2 h-3 w-20" />
            </div>
          ))}
        </div>
      </div>
      <WorkloadSkeleton />
      <SalarySkeleton />
    </div>
  )
}

function WorkloadSkeleton() {
  return (
    <div className={cn(glassCardClassName, 'min-h-[260px] min-w-0 flex-1 rounded-[28px] p-0')}>
      <div className="grid grid-cols-2 border-b border-border/70">
        {[1, 2, 3, 4].map((item, index) => (
          <div
            className={cn(
              'min-h-[82px] border-border/60 p-4',
              index % 2 === 0 && 'border-r',
              index < 2 && 'border-b'
            )}
            key={item}
          >
            <Skeleton className="h-2 w-24" />
            <Skeleton className="mt-4 h-6 w-8" />
            <Skeleton className="mt-2 h-2 w-32" />
          </div>
        ))}
      </div>
      <div className="p-4">
        <Skeleton className="h-3 w-36" />
        <Skeleton className="mt-3 h-5 w-44" />
        <div className="mt-4 flex gap-1">
          {Array.from({ length: 36 }, (_, index) => (
            <Skeleton className="h-6 w-1.5 rounded-full" key={index} />
          ))}
        </div>
      </div>
    </div>
  )
}

function SalarySkeleton() {
  return (
    <div className={cn(glassCardClassName, 'min-h-[260px] w-full rounded-[28px] p-4 xl:w-[390px]')}>
      <Skeleton className="h-4 w-24" />
      <div className="mt-3 aspect-video w-full rounded-2xl border border-border/70 bg-neutral-200 dark:bg-neutral-800/35 p-5">
        <div className="flex items-start justify-between">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-5 w-12" />
        </div>
        <div className="mt-10 flex items-center gap-4">
          <Skeleton className="h-12 w-12 rounded-lg" />
          <Skeleton className="h-5 w-32" />
        </div>
        <Skeleton className="mt-10 h-4 w-28" />
      </div>
    </div>
  )
}

function SalesTargetSkeleton() {
  return (
    <div className={cn(glassCardClassName, 'col-span-2 min-h-[280px] p-3 md:col-span-2 lg:col-span-4')}>
      <div className="flex items-center justify-between">
        <div>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="mt-2 h-2 w-20" />
        </div>
        <Skeleton className="h-6 w-10 rounded-full" />
      </div>
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)_50%] gap-3">
        <div>
          <Skeleton className="h-2 w-40" />
          <Skeleton className="mt-3 h-8 w-32" />
          <Skeleton className="mt-2 h-3 w-24" />
        </div>
        <ChartLineSkeleton />
      </div>
      <div className="mt-5 grid grid-cols-7 gap-1 rounded-full border border-border/60 bg-neutral-200/30 dark:bg-neutral-800/30 p-1">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton className="h-7 rounded-full" key={index} />
        ))}
      </div>
      <Skeleton className="mt-5 h-2 w-full rounded-full" />
      <div className="mt-5 space-y-3">
        {[1, 2, 3].map((row) => (
          <div className="flex items-center gap-3" key={row}>
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="mt-2 h-1.5 w-24" />
            </div>
            <Skeleton className="h-4 w-14" />
          </div>
        ))}
      </div>
    </div>
  )
}

function SalesActivitySkeleton() {
  return (
    <div className="col-span-2 grid min-h-[420px] grid-rows-2 gap-2 md:col-span-2 lg:col-span-8">
      <div className={cn(glassCardClassName, 'p-3')}>
        <div className="flex items-center justify-between">
          <div>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-2 h-2 w-28" />
          </div>
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
        <ChartLineSkeleton className="mt-6 h-32" />
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <MiniChartPanelSkeleton titleWidth="w-28" />
        <MiniChartPanelSkeleton titleWidth="w-36" />
      </div>
    </div>
  )
}

function ConversionGridSkeleton() {
  return (
    <div className={cn(glassCardClassName, 'col-span-2 min-h-[320px] p-4 md:col-span-1 lg:col-span-6')}>
      <div className="flex justify-between">
        <div className="flex gap-4">
          <MetricSkeleton />
          <MetricSkeleton />
        </div>
        <div className="hidden text-right sm:block">
          <Skeleton className="h-2 w-24" />
          <Skeleton className="mt-2 h-2 w-20" />
        </div>
      </div>
      <div className="my-4 border-t border-dashed border-border/70" />
      <div className="flex h-40 items-end justify-between gap-3">
        {[4, 8, 6, 9, 5, 10, 7, 3, 6, 8, 4, 5].map((height, index) => (
          <div className="flex flex-1 flex-col items-center gap-1" key={`${height}-${index}`}>
            {Array.from({ length: 10 }, (_, squareIndex) => (
              <Skeleton
                className={cn('h-2.5 w-2.5 rounded-[2px]', squareIndex >= 10 - height && 'opacity-90')}
                key={squareIndex}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function PresenceHeatmapSkeleton() {
  return (
    <div className={cn(glassCardClassName, 'col-span-2 min-h-[320px] p-4 md:col-span-1 lg:col-span-6')}>
      <div className="flex items-start justify-between">
        <div>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="mt-2 h-2 w-24" />
        </div>
        <Skeleton className="h-6 w-32" />
      </div>
      <div className="mt-4 flex gap-2">
        {[1, 2, 3].map((chip) => (
          <Skeleton className="h-7 w-28 rounded-full" key={chip} />
        ))}
      </div>
      <div className="mt-5 grid grid-cols-[repeat(26,minmax(0,1fr))] gap-1 rounded-xl border border-border/60 bg-neutral-200 dark:bg-neutral-800/25 p-4">
        {Array.from({ length: 182 }, (_, index) => (
          <Skeleton className="h-2 w-2 rounded-[2px]" key={index} />
        ))}
      </div>
    </div>
  )
}

function TaskCalendarSkeleton() {
  return (
    <div className="col-span-2 min-h-[480px] md:col-span-1 lg:col-span-4">
      <div className="h-full rounded-[26px] border border-border/70 bg-neutral-50/60 dark:bg-neutral-900/60 p-5 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-950/60">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-11 rounded-full" />
        </div>
        <div className="mt-4 grid grid-cols-7 gap-2">
          {Array.from({ length: 42 }, (_, index) => (
            <Skeleton className="aspect-square rounded-xl" key={index} />
          ))}
        </div>
        <Skeleton className="mt-5 h-3 w-full" />
        <Skeleton className="mt-4 h-8 w-full" />
      </div>
    </div>
  )
}

function TopDealsSkeleton() {
  return (
    <div className={cn(glassCardClassName, 'col-span-2 min-h-[480px] p-4 md:col-span-1 lg:col-span-5')}>
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-3 w-14" />
      </div>
      <div className="mt-5 flex h-12 overflow-hidden rounded-sm">
        {[28, 24, 22, 14, 12].map((width, index) => (
          <Skeleton className="h-full rounded-none" key={`${width}-${index}`} style={{ width: `${width}%` }} />
        ))}
      </div>
      <div className="mt-5 space-y-4">
        {[1, 2, 3, 4, 5].map((row) => (
          <div className="flex items-center gap-3 border-b border-border/40 pb-3" key={row}>
            <Skeleton className="h-2 w-2 rounded-full" />
            <div className="flex-1">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="mt-2 h-2 w-24" />
            </div>
            <Skeleton className="h-3 w-10" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
    </div>
  )
}

function ManagerDistributionSkeleton() {
  return (
    <div className={cn(glassCardClassName, 'col-span-2 min-h-[320px] p-4 md:col-span-1 lg:col-span-3')}>
      <div className="flex items-start justify-between">
        <div>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-2 h-2 w-36" />
        </div>
        <Skeleton className="h-6 w-10" />
      </div>
      <div className="mt-6 space-y-5">
        {[100, 72, 46, 24, 12].map((width, index) => (
          <div key={index}>
            <div className="mb-2 flex items-center gap-2">
              <Skeleton className="h-4 w-4 rounded-full" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-3 rounded-sm" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
    </div>
  )
}

function MiniChartPanelSkeleton({ titleWidth }: { titleWidth: string }) {
  return (
    <div className={cn(glassCardClassName, 'p-3')}>
      <Skeleton className={cn('h-4', titleWidth)} />
      <Skeleton className="mt-2 h-2 w-24" />
      <div className="mt-4 h-28 rounded-xl border border-border/60 p-3">
        <Skeleton className="h-full w-full rounded-full" />
      </div>
    </div>
  )
}

function MetricSkeleton() {
  return (
    <div>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-8 w-16" />
    </div>
  )
}

function ChartLineSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('relative h-24 overflow-hidden rounded-xl border border-border/50 bg-neutral-200/20 dark:bg-neutral-800/20', className)}>
      <Skeleton className="absolute bottom-8 left-4 h-1 w-1/4 rotate-[-8deg]" />
      <Skeleton className="absolute bottom-12 left-1/4 h-1 w-1/4 rotate-[7deg]" />
      <Skeleton className="absolute bottom-16 left-1/2 h-1 w-1/3 rotate-[-6deg]" />
    </div>
  )
}
