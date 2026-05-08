'use client'

import React from 'react'
import { Skeleton } from '@/components/ui/skeleton'

interface BoardLoadingSkeletonProps {
  showSpinner?: boolean
  title?: string
}

export function BoardLoadingSkeleton({ showSpinner = false, title = 'Yuklanmoqda' }: BoardLoadingSkeletonProps) {
  void title
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-b from-background via-background to-muted/20 shadow-xs">
      <div className="border-b border-border/60 bg-neutral-50/80 dark:bg-neutral-900/60 px-4 py-4 md:px-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="space-y-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-7 w-52" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-10 w-32 rounded-lg" />
            <Skeleton className="h-10 w-44 rounded-lg" />
            <Skeleton className="h-10 w-28 rounded-lg" />
          </div>
        </div>
      </div>

      <div className="border-b border-border/60 bg-neutral-50/70 dark:bg-neutral-900/60 px-4 py-4 md:px-5">
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div
              key={index}
              className="rounded-xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-950/80 px-4 py-3 shadow-xs"
            >
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-3 h-8 w-20" />
              <Skeleton className="mt-2 h-3 w-32" />
            </div>
          ))}
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden bg-neutral-200/[0.18] dark:bg-neutral-800/[0.18]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.07),transparent_38%),radial-gradient(circle_at_bottom_right,hsl(var(--muted-foreground)/0.06),transparent_32%)]" />
        <div className="relative h-full overflow-hidden px-4 py-4 md:px-5">
          <div className="flex h-full min-w-max gap-4">
          {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="w-[320px] space-y-3 rounded-2xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-950/80 p-4 shadow-xs"
              >
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              {Array.from({ length: showSpinner ? 2 : 4 }).map((__, cardIndex) => (
                  <div
                    key={cardIndex}
                    className="space-y-2 rounded-xl border border-border/60 bg-neutral-50/70 dark:bg-neutral-900/60 p-3"
                  >
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          ))}
        </div>
        </div>
      </div>
    </div>
  )
}
