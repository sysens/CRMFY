'use client'

import { CheckCircle2, XCircle } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { RandevuCheckResult } from './randevu-upload-types'

interface RandevuPdfUploadResultProps {
  iconSize: number
  isCompact: boolean
  result: RandevuCheckResult
  textSize: string
}

export function RandevuPdfUploadResult({
  iconSize,
  isCompact,
  result,
  textSize,
}: RandevuPdfUploadResultProps) {
  if (!result.success) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-2">
        <XCircle size={iconSize} className="mt-0.5 shrink-0 text-destructive" />
        <div className="flex-1">
          <p className={cn('font-semibold text-destructive', isCompact ? 'text-[10px]' : textSize)}>Xatolik</p>
          <p className={cn('mt-0.5 text-destructive/80', isCompact ? 'text-[10px]' : textSize)}>{result.error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2 rounded-lg border border-green-500/20 bg-green-500/10 p-2">
        <CheckCircle2 size={iconSize} className="mt-0.5 shrink-0 text-green-500" />
        <p className={cn('font-semibold text-green-700 dark:text-green-400', isCompact ? 'text-[10px]' : textSize)}>
          Ma'lumotlar o'qildi
        </p>
      </div>
      <div className="rounded-lg border border-border bg-neutral-200 dark:bg-neutral-800 p-2">
        <p className={cn('mb-1 font-semibold text-neutral-950 dark:text-neutral-50', isCompact ? 'text-[10px]' : textSize)}>
          {isCompact ? "Olingan ma'lumotlar:" : "Randevu faylidan olingan ma'lumotlar:"}
        </p>
        <div className={cn('space-y-0.5 text-neutral-500 dark:text-neutral-400', isCompact ? 'text-[10px]' : textSize)}>
          <p>
            <span className="font-medium">{isCompact ? "Ro'yxat:" : "Ro'yxat raqami:"}</span>{' '}
            {result.extractedData.registrationNumber}
          </p>
          <p>
            <span className="font-medium">{isCompact ? 'Hujjat:' : 'Hujjat raqami:'}</span>{' '}
            {result.extractedData.documentNumber}
          </p>
          {result.extractedData.phone ? (
            <p>
              <span className="font-medium">{isCompact ? 'Tel:' : 'Telefon:'}</span> {result.extractedData.phone}
            </p>
          ) : null}
          {result.extractedData.email ? (
            <p>
              <span className="font-medium">Email:</span> {result.extractedData.email}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
