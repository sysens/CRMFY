'use client'

import React from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { DealColumn } from './types'
import {
  LABEL_SELECTED_COUNT,
  LABEL_MOVE_TO,
  LABEL_MOVING,
  LABEL_DELETE,
  LABEL_CANCEL,
  ARIA_SELECT_STAGE,
  ARIA_DELETE_SELECTED,
  ARIA_CANCEL_SELECTION,
} from './constants'

interface BulkActionsBarProps {
  selectedCount: number
  columns: DealColumn[]
  canMove: boolean
  canDelete: boolean
  onMove: (stageId: string) => void
  onDelete: () => void
  onCancel: () => void
  isBulkMoving: boolean
  isBulkDeleting: boolean
}

export function BulkActionsBar({
  selectedCount,
  columns,
  canMove,
  canDelete,
  onMove,
  onDelete,
  onCancel,
  isBulkMoving,
  isBulkDeleting,
}: BulkActionsBarProps) {
  if (selectedCount === 0) return null

  return (
    <div className="absolute bottom-6 left-1/2 z-50 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl border border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-3 py-3 sm:px-5 text-neutral-950 dark:text-neutral-50 shadow-xl backdrop-blur animate-in fade-in slide-in-from-bottom-4 duration-300">
      <span className="text-sm font-medium">{selectedCount} {LABEL_SELECTED_COUNT}</span>
      <div className="h-6 w-px bg-border/70 max-sm:hidden" />
      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
        {canMove ? (
          // value="" — tanlov saqlanib qolmaydi: xatodan keyin o'sha bosqichni qayta tanlash ham ishlaydi
          <Select value="" onValueChange={onMove} disabled={isBulkMoving || isBulkDeleting}>
            <SelectTrigger className="h-9 w-[160px] rounded-xl border-border/70 bg-neutral-50 dark:bg-neutral-950 text-xs shadow-none" aria-label={ARIA_SELECT_STAGE}>
              {isBulkMoving ? (
                <span className="flex items-center gap-1">
                  <Loader2 size={12} className="animate-spin" /> {LABEL_MOVING}
                </span>
              ) : (
                <SelectValue placeholder={LABEL_MOVE_TO} />
              )}
            </SelectTrigger>
            <SelectContent>
              {columns.map((col) => (
                <SelectItem key={col.id} value={col.id}>
                  {col.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {canDelete ? (
          <Button
            variant="destructive"
            size="sm"
            className="h-9 rounded-xl px-3 text-xs font-semibold"
            onClick={onDelete}
            disabled={isBulkDeleting || isBulkMoving}
            aria-label={ARIA_DELETE_SELECTED}
          >
            {isBulkDeleting ? (
              <Loader2 size={14} className="mr-1 animate-spin" />
            ) : (
              <Trash2 size={14} className="mr-1" />
            )}
            {LABEL_DELETE}
          </Button>
        ) : null}
        <Button 
          variant="outline" 
          size="sm" 
          className="h-9 rounded-xl border-border/70 px-3 text-xs font-medium"
          onClick={onCancel}
          disabled={isBulkMoving || isBulkDeleting}
          aria-label={ARIA_CANCEL_SELECTION}
        >
          {LABEL_CANCEL}
        </Button>
      </div>
    </div>
  )
}
