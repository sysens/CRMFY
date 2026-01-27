/**
 * Bulk Actions Bar Component
 * 
 * Ko'plab vazifalarni boshqarish uchun action bar
 */

'use client'

import { CheckCircle2, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

interface BulkActionsBarProps {
  selectedCount: number
  isBulkLoading: boolean
  onBulkComplete: () => void
  onBulkDelete: () => void
  onClearSelection: () => void
}

export function BulkActionsBar({
  selectedCount,
  isBulkLoading,
  onBulkComplete,
  onBulkDelete,
  onClearSelection,
}: BulkActionsBarProps) {
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    if (selectedCount > 0) {
      setIsVisible(true)
    } else {
      setIsVisible(false)
    }
  }, [selectedCount])

  if (!isVisible) return null

  return (
    <div 
      className={cn(
        "px-4 py-2 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-100 dark:border-blue-900/30 flex items-center justify-between",
        selectedCount > 0 && "animate-in slide-in-from-top duration-200"
      )}
      role="toolbar"
      aria-label="Ko'plab vazifalarni boshqarish"
    >
      <div className="flex items-center gap-4">
        <span 
          className="text-sm font-medium text-blue-700 dark:text-blue-400"
          role="status"
          aria-live="polite"
        >
          {selectedCount} ta vazifa tanlandi
        </span>
        <div className="h-4 w-px bg-blue-200 dark:bg-blue-800" aria-hidden="true" />
        <div className="flex items-center gap-2">
          <Button 
            variant="ghost" 
            size="sm" 
            className="text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 hover:text-blue-800 dark:hover:text-blue-300 gap-2"
            onClick={onBulkComplete}
            disabled={isBulkLoading}
            aria-label={`${selectedCount} ta vazifani bajarilgan deb belgilash`}
          >
            <CheckCircle2 size={14} aria-hidden="true" />
            Bajarildi
          </Button>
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
        </div>
      </div>
      <Button 
        variant="ghost" 
        size="sm" 
        onClick={onClearSelection}
        className="text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 gap-2"
        aria-label="Tanlovni bekor qilish"
      >
        <X size={14} aria-hidden="true" />
        Bekor qilish
      </Button>
    </div>
  )
}
