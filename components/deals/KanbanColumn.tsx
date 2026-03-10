'use client'

import React from 'react'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Trash2, Zap, Check, X, Loader2, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { DealColumn, Deal } from './types'
import { SortableDealItem, DroppableColumnBody } from './DealsSortable'
import { calcColumnTotal } from './utils/calculations'
import { formatCurrencyValue } from '@/lib/currency'
import {
  LABEL_STAGE_NAME,
  LABEL_STAGE_CATEGORY,
  LABEL_STAGE_ACTIVE,
  LABEL_STAGE_WON,
  LABEL_STAGE_LOST,
  LABEL_SAVE,
  LABEL_EDIT_TO_CLICK,
  LABEL_ADMIN_ONLY,
  ARIA_AUTOMATION,
  ARIA_DELETE_STAGE_BTN,
  ARIA_SAVE_STAGE,
  ARIA_CANCEL_EDIT,
  ARIA_CATEGORY_SELECT,
} from './constants'

interface KanbanColumnProps {
  column: DealColumn
  selectedDeals: Set<string>
  canSelectDeals: boolean
  onSelectDeal: (id: string, selected: boolean) => void
  onDealClick: (dealId: string) => void
  canEditStage: boolean
  canDeleteStage: boolean
  editingStageId: string | null
  stageNameInput: string
  stageTypeInput: 'normal' | 'won' | 'lost'
  onEditStage: (stageId: string, name: string, type: 'normal' | 'won' | 'lost') => void
  onStageNameChange: (name: string) => void
  onStageTypeChange: (type: 'normal' | 'won' | 'lost') => void
  onSaveStage: (stageId: string) => void
  onCancelEdit: () => void
  onDeleteStage: (stageId: string, name: string) => void
  onAutomation: (stageId: string, name: string) => void
}

type RgbColor = {
  r: number
  g: number
  b: number
}

function parseColorToken(color: string): RgbColor | null {
  const value = color.trim()

  if (value.startsWith('#')) {
    const hex = value.slice(1)

    if (hex.length === 3) {
      return {
        r: Number.parseInt(hex[0] + hex[0], 16),
        g: Number.parseInt(hex[1] + hex[1], 16),
        b: Number.parseInt(hex[2] + hex[2], 16),
      }
    }

    if (hex.length === 6) {
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
      }
    }
  }

  const rgbMatch = value.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/)
  if (!rgbMatch) {
    return null
  }

  return {
    r: Number.parseInt(rgbMatch[1], 10),
    g: Number.parseInt(rgbMatch[2], 10),
    b: Number.parseInt(rgbMatch[3], 10),
  }
}

function normalizeChannel(value: number): number {
  const normalized = value / 255
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4
}

function hasLightBackground(color: string): boolean {
  const parsed = parseColorToken(color)
  if (!parsed) {
    return false
  }

  const luminance =
    0.2126 * normalizeChannel(parsed.r) +
    0.7152 * normalizeChannel(parsed.g) +
    0.0722 * normalizeChannel(parsed.b)

  return luminance > 0.55
}

export const KanbanColumn = React.memo(function KanbanColumn({
  column,
  selectedDeals,
  canSelectDeals,
  onSelectDeal,
  onDealClick,
  canEditStage,
  canDeleteStage,
  editingStageId,
  stageNameInput,
  stageTypeInput,
  onEditStage,
  onStageNameChange,
  onStageTypeChange,
  onSaveStage,
  onCancelEdit,
  onDeleteStage,
  onAutomation,
}: KanbanColumnProps) {
  const count = column.deals.length
  const totalValueCol = calcColumnTotal(column)
  const formattedColumnValue = formatCurrencyValue(totalValueCol / 100, column.deals[0]?.currency || 'USD', {
    locale: 'uz-UZ',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })
  const lightBackground = hasLightBackground(column.color)
  const headerTextClass = lightBackground ? 'text-slate-950' : 'text-white'
  const headerMetaClass = lightBackground ? 'text-slate-900/80' : 'text-white/90'
  const headerActionClass = lightBackground
    ? 'text-slate-700 hover:bg-black/10 hover:text-slate-950'
    : 'text-white/75 hover:bg-white/10 hover:text-white'

  return (
    <div className="flex h-full w-[340px] flex-col overflow-hidden border backdrop-blur">
      <div 
        className={cn(
          "sticky top-0 z-10 px-4 py-0.5 backdrop-blur",
        )}
        style={{ backgroundColor: column.color}}
      >
        <div className="flex w-full items-start justify-between gap-2">
          {editingStageId === column.id ? (
            <div className="flex w-full flex-col gap-3 rounded-xl border border-border/60 bg-muted/30 p-3 shadow-inner">
              <Input
                autoFocus
                className="h-9 rounded-lg border-border/70 bg-background text-xs font-semibold uppercase tracking-[0.14em]"
                value={stageNameInput}
                onChange={(e) => onStageNameChange(e.target.value)}
                placeholder={LABEL_STAGE_NAME}
              />
              <Select 
                value={stageTypeInput} 
                onValueChange={(val: 'normal' | 'won' | 'lost') => onStageTypeChange(val)}
              >
                <SelectTrigger className="h-9 rounded-lg border-border/70 bg-background text-[10px] uppercase tracking-[0.14em]" aria-label={ARIA_CATEGORY_SELECT}>
                  <SelectValue placeholder={LABEL_STAGE_CATEGORY} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="normal">{LABEL_STAGE_ACTIVE}</SelectItem>
                  <SelectItem value="won">{LABEL_STAGE_WON}</SelectItem>
                  <SelectItem value="lost">{LABEL_STAGE_LOST}</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2">
                <Button 
                  size="sm" 
                  className="h-8 flex-1 rounded-lg px-3 text-[10px] font-semibold uppercase tracking-[0.14em]" 
                  onClick={() => onSaveStage(column.id)}
                  aria-label={ARIA_SAVE_STAGE}
                >
                  <Check className="w-3 h-3 mr-1" /> {LABEL_SAVE}
                </Button>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="h-8 rounded-lg px-3 text-[10px]" 
                  onClick={onCancelEdit}
                  aria-label={ARIA_CANCEL_EDIT}
                >
                  <X className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="group/header flex w-full items-center justify-between gap-2">
              <div className="min-w-0 flex items-center justify-center">
                <h3 
                  className={cn(
                    'truncate pr-2.5 text-sm font-semibold tracking-tight',
                    headerTextClass,
                    canEditStage &&
                      (lightBackground
                        ? 'cursor-pointer transition-colors hover:text-slate-950/80'
                        : 'cursor-pointer transition-colors hover:text-white/85')
                  )}
                  onClick={() => {
                    if (canEditStage) {
                      onEditStage(column.id, column.title, column.stageType || 'normal')
                    }
                  }}
                  title={canEditStage ? LABEL_EDIT_TO_CLICK : LABEL_ADMIN_ONLY}
                >
                  {column.title}
                </h3>
                <div className={cn('flex items-center gap-2 text-[11px]', headerMetaClass)}>
                  <span>{count}</span>
                  <span aria-hidden="true">•</span>
                  <span className={cn('font-medium', headerTextClass)}>{formattedColumnValue}</span>
                </div>
              </div>
              {(canEditStage || canDeleteStage) && (
                <div className="flex items-center opacity-0 transition-all group-hover/header:opacity-950">
                  {canEditStage && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onAutomation(column.id, column.title)
                      }}
                      className={cn('rounded-lg p-2 transition-colors', headerActionClass)}
                      title={ARIA_AUTOMATION}
                      aria-label={ARIA_AUTOMATION}
                    >
                      <Zap size={14} />
                    </button>
                  )}
                  {canDeleteStage && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteStage(column.id, column.title)
                      }}
                      className={cn('rounded-lg p-2 transition-colors', headerActionClass)}
                      title={ARIA_DELETE_STAGE_BTN}
                      aria-label={ARIA_DELETE_STAGE_BTN}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <DroppableColumnBody column={column}>
        <SortableContext items={column.deals.map((d: Deal) => d.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col  gap-3 p-3">
            {column.deals.map((deal: Deal) => (
              <div
                
                key={deal.id}
                onClick={(event) => {
                  const target = event.target as HTMLElement | null
                  if (target?.closest('[data-deal-select="true"]')) {
                    return
                  }
                  onDealClick(deal.id)
                }}
              >
                <SortableDealItem 
                  deal={deal} 
                  isSelected={selectedDeals.has(deal.id)}
                  onSelect={canSelectDeals ? onSelectDeal : undefined}
                />
              </div>
            ))}
          </div>
        </SortableContext>
      </DroppableColumnBody>
    </div>
  )
})

interface AddStageButtonProps {
  isAddingStage: boolean
  canCreateStage: boolean
  onClick: () => void
}

export function AddStageButton({ isAddingStage, canCreateStage, onClick }: AddStageButtonProps) {
  return (
    <div className="flex h-full w-14 justify-center pt-16 opacity-70 transition-opacity hover:opacity-100">
      <Button 
        variant="secondary" 
        size="icon" 
        className="h-10 w-10 rounded-2xl border border-border/60 bg-background/90 text-foreground shadow-sm hover:bg-muted"
        onClick={onClick}
        disabled={isAddingStage || !canCreateStage}
      >
        {isAddingStage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus size={20} />}
      </Button>
    </div>
  )
}
