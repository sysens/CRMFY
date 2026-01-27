'use client'

import React from 'react'
import { Loader2 } from 'lucide-react'

interface BoardLoadingSkeletonProps {
  showSpinner?: boolean
}

export function BoardLoadingSkeleton({ showSpinner = false }: BoardLoadingSkeletonProps) {
  return (
    <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card">
        <div className="flex items-center gap-4">
          <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">
            Yuklanmoqda...
          </h2>
        </div>
      </div>
      <div className="flex-1 flex items-center justify-center">
        {showSpinner ? (
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        ) : (
          <div className="animate-pulse text-muted-foreground">Yuklanmoqda...</div>
        )}
      </div>
    </div>
  )
}
