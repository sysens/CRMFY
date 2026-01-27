/**
 * Deal Detail Skeleton Component
 * 
 * Bitim detallari yuklanayotganda ko'rsatiladigan skeleton
 */

'use client'

import { Loader2 } from 'lucide-react'
import { LOADING_DEAL } from '../constants'

interface DealDetailSkeletonProps {
  onClose: () => void
}

export function DealDetailSkeleton({ onClose }: DealDetailSkeletonProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div 
        className="fixed inset-0 bg-black/50" 
        onClick={onClose}
        aria-hidden="true"
      />
      <div 
        className="relative bg-background rounded-xl shadow-xl w-full max-w-2xl p-12 flex flex-col items-center justify-center border border-border"
        role="status"
        aria-busy="true"
        aria-live="polite"
        aria-label={LOADING_DEAL}
      >
        <Loader2 className="animate-spin text-primary mb-4" size={32} aria-hidden="true" />
        <p className="text-muted-foreground font-medium">{LOADING_DEAL}</p>
      </div>
    </div>
  )
}
