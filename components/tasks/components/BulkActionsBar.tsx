/**
 * Bulk Actions Bar Component
 * 
 * Ko'plab vazifalarni boshqarish uchun action bar
 */

'use client'

import { CheckCircle2, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface BulkActionsBarProps {
  selectedCount: number
  isBulkLoading: boolean
  /** Berilmasa tanlanganlarni tahrirlash huquqi yo'q — tugma ko'rsatilmaydi */
  onBulkComplete?: () => void
  /** Berilmasa tanlanganlarni o'chirish huquqi yo'q — tugma ko'rsatilmaydi */
  onBulkDelete?: () => void
  onClearSelection: () => void
}

export function BulkActionsBar({
  selectedCount,
  isBulkLoading,
  onBulkComplete,
  onBulkDelete,
  onClearSelection,
}: BulkActionsBarProps) {
  const isVisible = selectedCount > 0

  if (!isVisible) return null

  return (
    <div 
      className={cn(
        "flex items-center justify-between border-b border-primary/20 bg-primary/10 px-4 py-2 backdrop-blur",
        selectedCount > 0 && "animate-in slide-in-from-top duration-200"
      )}
      role="toolbar"
      aria-label="Ko'plab vazifalarni boshqarish"
    >
      <div className="flex items-center gap-4">
        <span 
          className="text-sm font-medium text-primary"
          role="status"
          aria-live="polite"
        >
          {selectedCount} ta vazifa tanlandi
        </span>
        <div className="h-4 w-px bg-primary/25" aria-hidden="true" />
        <div className="flex items-center gap-2">
          {onBulkComplete ? (
            <Button
              variant="ghost"
              size="sm"
              className="gap-2 text-primary hover:bg-primary/10 hover:text-primary"
              onClick={onBulkComplete}
              disabled={isBulkLoading}
              aria-label={`${selectedCount} ta vazifani bajarilgan deb belgilash`}
            >
              <CheckCircle2 size={14} aria-hidden="true" />
              Bajarildi
            </Button>
          ) : null}
          {onBulkDelete ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/40 hover:text-red-700 dark:hover:text-red-300 gap-2"
              onClick={onBulkDelete}
              disabled={isBulkLoading}
              aria-label={`${selectedCount} ta vazifani o'chirish`}
            >
              <Trash2 size={14} aria-hidden="true" />
              O'chirish
            </Button>
          ) : null}
        </div>
      </div>
      <Button 
        variant="ghost" 
        size="sm" 
        onClick={onClearSelection}
        className="gap-2 text-primary hover:bg-primary/10"
        aria-label="Tanlovni bekor qilish"
      >
        <X size={14} aria-hidden="true" />
        Bekor qilish
      </Button>
    </div>
  )
}
