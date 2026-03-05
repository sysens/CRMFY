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
  LABEL_DEALS_COUNT,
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

  return (
    <div className="w-[340px] flex flex-col h-full rounded-lg overflow-hidden bg-muted/30">
      <div 
        className={cn(
          "p-3 flex flex-col items-center justify-between border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 border-t-4",
        )}
        style={{ borderTopColor: column.color || 'hsl(var(--muted-foreground))' }}
      >
        <div className="flex items-center justify-between w-full mb-1">
          {editingStageId === column.id ? (
            <div className="flex flex-col gap-2 w-full p-2 bg-muted/50 rounded-md border border-border shadow-inner">
              <Input
                autoFocus
                className="h-8 text-xs font-bold uppercase"
                value={stageNameInput}
                onChange={(e) => onStageNameChange(e.target.value)}
                placeholder={LABEL_STAGE_NAME}
              />
              <Select 
                value={stageTypeInput} 
                onValueChange={(val: 'normal' | 'won' | 'lost') => onStageTypeChange(val)}
              >
                <SelectTrigger className="h-8 text-[10px] uppercase bg-card border-border" aria-label={ARIA_CATEGORY_SELECT}>
                  <SelectValue placeholder={LABEL_STAGE_CATEGORY} />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="normal">{LABEL_STAGE_ACTIVE}</SelectItem>
                  <SelectItem value="won">{LABEL_STAGE_WON}</SelectItem>
                  <SelectItem value="lost">{LABEL_STAGE_LOST}</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex gap-1 justify-center">
                <Button 
                  size="sm" 
                  className="h-7 px-2 text-[10px] w-full" 
                  onClick={() => onSaveStage(column.id)}
                  aria-label={ARIA_SAVE_STAGE}
                >
                  <Check className="w-3 h-3 mr-1" /> {LABEL_SAVE}
                </Button>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="h-7 px-2 text-[10px]" 
                  onClick={onCancelEdit}
                  aria-label={ARIA_CANCEL_EDIT}
                >
                  <X className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-1 group/header w-full">
              <h3 
                className={cn(
                  "text-xs font-bold text-foreground uppercase tracking-wide",
                  canEditStage && "cursor-pointer hover:text-primary transition-colors"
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
              {(canEditStage || canDeleteStage) && (
                <div className="opacity-0 group-hover/header:opacity-100 flex items-center transition-all">
                  {canEditStage && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onAutomation(column.id, column.title)
                      }}
                      className="p-1 text-muted-foreground hover:text-primary rounded"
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
                      className="p-1 text-muted-foreground hover:text-destructive rounded"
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
        <div className="text-[11px] text-muted-foreground font-medium">
          {count} {LABEL_DEALS_COUNT}{' '}
          <span className="text-foreground font-bold">
            {formatCurrencyValue(totalValueCol / 100, column.deals[0]?.currency || 'USD', {
              locale: 'uz-UZ',
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
            })}
          </span>
        </div>
      </div>

      <DroppableColumnBody column={column}>
        <SortableContext items={column.deals.map((d: Deal) => d.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-3 p-1">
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
    <div className="w-12 h-full pt-14 flex justify-center opacity-50 hover:opacity-100 transition-opacity">
      <Button 
        variant="secondary" 
        size="icon" 
        className="w-8 h-8 bg-muted text-foreground hover:bg-muted/80"
        onClick={onClick}
        disabled={isAddingStage || !canCreateStage}
      >
        {isAddingStage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus size={20} />}
      </Button>
    </div>
  )
}
