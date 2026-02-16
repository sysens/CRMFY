'use client'

import React from 'react'
import { Skeleton } from '@/components/ui/skeleton'

interface BoardLoadingSkeletonProps {
  showSpinner?: boolean
  title?: string
}

export function BoardLoadingSkeleton({ showSpinner = false, title = 'Yuklanmoqda' }: BoardLoadingSkeletonProps) {
  return (
    <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card">
        <div className="flex items-center gap-4">
          <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">{title}</h2>
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-32" />
        </div>
      </div>

      <div className="flex-1 overflow-hidden bg-muted/30 p-4">
        <div className="flex h-full min-w-max gap-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="w-[320px] rounded-lg border border-border bg-background/70 p-3 space-y-3">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              {Array.from({ length: showSpinner ? 2 : 4 }).map((__, cardIndex) => (
                <div key={cardIndex} className="rounded-md border border-border p-3 space-y-2">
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
  )
}
