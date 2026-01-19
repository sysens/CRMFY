'use client'

import React from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { DealColumn } from './types'

interface BulkActionsBarProps {
  selectedCount: number
  columns: DealColumn[]
  onMove: (stageId: string) => void
  onDelete: () => void
  onCancel: () => void
  isBulkMoving: boolean
  isBulkDeleting: boolean
}

export function BulkActionsBar({
  selectedCount,
  columns,
  onMove,
  onDelete,
  onCancel,
  isBulkMoving,
  isBulkDeleting,
}: BulkActionsBarProps) {
  if (selectedCount === 0) return null

  return (
    <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground px-6 py-3 rounded-full shadow-2xl flex items-center gap-6 z-50 animate-in fade-in slide-in-from-bottom-4 duration-300">
      <span className="text-sm font-medium">{selectedCount} ta bitim tanlandi</span>
      <div className="h-4 w-px bg-primary-foreground/20" />
      <div className="flex items-center gap-3">
        <Select onValueChange={onMove} disabled={isBulkMoving || isBulkDeleting}>
          <SelectTrigger className="h-8 w-[140px] text-xs bg-primary-foreground/10 border-none text-primary-foreground ring-offset-primary focus:ring-primary-foreground/30" aria-label="Bosqichni tanlang">
            {isBulkMoving ? (
              <span className="flex items-center gap-1">
                <Loader2 size={12} className="animate-spin" /> Ko'chirilmoqda...
              </span>
            ) : (
              <SelectValue placeholder="Ko'chirish..." />
            )}
          </SelectTrigger>
          <SelectContent className="bg-primary text-primary-foreground border-primary-foreground/20">
            {columns.map(col => (
              <SelectItem key={col.id} value={col.id} className="focus:bg-primary-foreground/20 focus:text-primary-foreground">
                {col.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button 
          variant="destructive" 
          size="sm" 
          className="h-8 text-xs font-bold uppercase bg-destructive text-destructive-foreground"
          onClick={onDelete}
          disabled={isBulkDeleting || isBulkMoving}
          aria-label="Tanlangan bitimlarni o'chirish"
        >
          {isBulkDeleting ? (
            <Loader2 size={14} className="mr-1 animate-spin" />
          ) : (
            <Trash2 size={14} className="mr-1" />
          )}
          O'chirish
        </Button>
        <Button 
          variant="ghost" 
          size="sm" 
          className="h-8 text-xs text-primary-foreground/70 hover:text-primary-foreground hover:bg-primary-foreground/10"
          onClick={onCancel}
          disabled={isBulkMoving || isBulkDeleting}
          aria-label="Tanlovni bekor qilish"
        >
          Bekor qilish
        </Button>
      </div>
    </div>
  )
}
