'use client'

import React from 'react'
import type { HTMLAttributes } from 'react'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Check, Loader2, Pencil, Plus, Trash2, X, Zap } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { resolveKanbanTone, WorkflowKanbanColumnShell } from '@/components/kanban/WorkflowKanbanColumnShell'
import type { DealColumn, Deal } from './types'
import { SortableDealItem, DroppableColumnBody } from './DealsSortable'
import {
  LABEL_STAGE_NAME,
  LABEL_STAGE_CATEGORY,
  LABEL_STAGE_ACTIVE,
  LABEL_STAGE_WON,
  LABEL_STAGE_LOST,
  LABEL_SAVE,
  LABEL_ADMIN_ONLY,
  LABEL_ADD_STAGE,
  ARIA_AUTOMATION,
  ARIA_DELETE_STAGE_BTN,
  ARIA_SAVE_STAGE,
  ARIA_CANCEL_EDIT,
  ARIA_CATEGORY_SELECT,
  LABEL_LOAD_MORE,
  TEXT_SHOW_CLOSED,
} from './constants'

interface KanbanColumnProps {
  column: DealColumn
  collapsed: boolean
  /** Ta'lim moduli yoqilgan bo'lsa universitet/fakultet/dastur badge'lari ko'rsatiladi */
  showEducationBadges?: boolean
  isLoadingMore?: boolean
  onLoadMore?: (stageId: string) => void
  /** Qidiruv yoki filtr yoqilgan: bo'sh ustun "bitim yo'q" degani emas */
  isFiltered?: boolean
  /** Yashirilgan yopiq bitimlarni ko'rsatish */
  onShowClosed?: () => void
  selectedDeals: Set<string>
  canSelectDeals: boolean
  canMoveDeals: boolean
  dragHandleProps?: HTMLAttributes<HTMLDivElement>
  onSelectDeal: (id: string, selected: boolean) => void
  onDealClick: (dealId: string) => void
  canEditStage: boolean
  canDeleteStage: boolean
  canViewAutomations: boolean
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
  /** Berilmasa "Qo'shish" tugmasi ko'rsatilmaydi (ruxsat yo'q) */
  onAddDeal?: (stageId: string) => void
  onToggleCollapsed: (stageId: string) => void
}

function StageEditPanel({
  column,
  stageNameInput,
  stageTypeInput,
  onStageNameChange,
  onStageTypeChange,
  onSaveStage,
  onCancelEdit,
}: Pick<
  KanbanColumnProps,
  | 'column'
  | 'stageNameInput'
  | 'stageTypeInput'
  | 'onStageNameChange'
  | 'onStageTypeChange'
  | 'onSaveStage'
  | 'onCancelEdit'
>) {
  return (
    <div className="mb-3 space-y-3 rounded-xl border border-border/60 bg-neutral-50/70 dark:bg-neutral-950/70 p-3 shadow-sm backdrop-blur">
      <Input
        autoFocus
        className="h-9 rounded-lg border-border/70 bg-neutral-50 dark:bg-neutral-950 text-xs font-semibold uppercase tracking-[0.14em]"
        value={stageNameInput}
        onChange={(e) => onStageNameChange(e.target.value)}
        placeholder={LABEL_STAGE_NAME}
      />
      <Select value={stageTypeInput} onValueChange={(val: 'normal' | 'won' | 'lost') => onStageTypeChange(val)}>
        <SelectTrigger className="h-9 rounded-lg border-border/70 bg-neutral-50 dark:bg-neutral-950 text-[10px] uppercase tracking-[0.14em]" aria-label={ARIA_CATEGORY_SELECT}>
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
          <Check className="mr-1 h-3 w-3" />
          {LABEL_SAVE}
        </Button>
        <Button size="sm" variant="outline" className="h-8 rounded-lg px-3 text-[10px]" onClick={onCancelEdit} aria-label={ARIA_CANCEL_EDIT}>
          <X className="h-3 w-3" />
        </Button>
      </div>
    </div>
  )
}

export const KanbanColumn = React.memo(function KanbanColumn({
  column,
  collapsed,
  showEducationBadges = true,
  isLoadingMore = false,
  onLoadMore,
  isFiltered = false,
  onShowClosed,
  selectedDeals,
  canSelectDeals,
  canMoveDeals,
  dragHandleProps,
  onSelectDeal,
  onDealClick,
  canEditStage,
  canDeleteStage,
  canViewAutomations,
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
  onAddDeal,
  onToggleCollapsed,
}: KanbanColumnProps) {
  // Sarlavhadagi son — server hisoblagan jami (faqat yuklangan kartalar emas).
  const count = typeof column.totalDeals === 'number' ? column.totalDeals : column.deals.length
  const isEditing = editingStageId === column.id
  const canLoadMore = Boolean(onLoadMore && column.hasMore && column.nextCursor)

  return (
    <WorkflowKanbanColumnShell
      accentColor={column.color}
      collapsed={collapsed}
      count={count}
      dragHandleProps={dragHandleProps}
      emptyLabel={isFiltered ? "Filtrga mos bitim yo'q." : "Bu bosqichda hozircha bitim yo'q."}
      onAdd={onAddDeal ? () => onAddDeal(column.id) : undefined}
      onCollapse={() => onToggleCollapsed(column.id)}
      onTitleClick={
        canEditStage
          ? () => onEditStage(column.id, column.title, column.stageType || 'normal')
          : undefined
      }
      title={column.title || LABEL_ADMIN_ONLY}
      tone={resolveKanbanTone(column.stageType || column.color)}
      menuItems={[
        ...(canEditStage
          ? [{
              icon: <Pencil className="h-4 w-4" />,
              label: 'Tahrirlash',
              onSelect: () => onEditStage(column.id, column.title, column.stageType || 'normal'),
            }]
          : []),
        ...(canViewAutomations
          ? [{
              icon: <Zap className="h-4 w-4" />,
              label: ARIA_AUTOMATION,
              onSelect: () => onAutomation(column.id, column.title),
            }]
          : []),
        ...(canDeleteStage
          ? [{
              destructive: true,
              icon: <Trash2 className="h-4 w-4" />,
              label: ARIA_DELETE_STAGE_BTN,
              onSelect: () => onDeleteStage(column.id, column.title),
            }]
          : []),
      ]}
    >
      {isEditing ? (
        <StageEditPanel
          column={column}
          stageNameInput={stageNameInput}
          stageTypeInput={stageTypeInput}
          onStageNameChange={onStageNameChange}
          onStageTypeChange={onStageTypeChange}
          onSaveStage={onSaveStage}
          onCancelEdit={onCancelEdit}
        />
      ) : null}
      {column.closedHidden && count > 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-neutral-300/70 bg-neutral-50/45 px-4 py-2 text-xs font-medium text-neutral-500 dark:border-neutral-800/80 dark:bg-neutral-950/35 dark:text-neutral-400">
          Yopilgan bitimlar yashirilgan
          <Button type="button" variant="link" size="sm" className="h-7 px-0 text-xs" onClick={onShowClosed}>
            {TEXT_SHOW_CLOSED}
          </Button>
        </div>
      ) : null}
      <DroppableColumnBody column={column}>
        <SortableContext items={column.deals.map((d: Deal) => d.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-3">
            {column.deals.map((deal: Deal) => (
              <div
                key={deal.id}
                onClick={(event) => {
                  const target = event.target as HTMLElement | null
                  if (target?.closest('[data-deal-select="true"]')) return
                  onDealClick(deal.id)
                }}
              >
                <SortableDealItem
                  deal={deal}
                  isSelected={selectedDeals.has(deal.id)}
                  onSelect={canSelectDeals ? onSelectDeal : undefined}
                  showEducationBadges={showEducationBadges}
                  dragDisabled={!canMoveDeals}
                />
              </div>
            ))}
          </div>
        </SortableContext>
      </DroppableColumnBody>
      {canLoadMore ? (
        <Button
          type="button"
          variant="ghost"
          className="h-9 w-full rounded-xl border border-dashed border-neutral-300/70 bg-neutral-50/35 text-[12px] font-semibold text-neutral-500 shadow-sm backdrop-blur-md hover:border-primary/25 hover:bg-primary/10 hover:text-primary-strong dark:border-neutral-800/80 dark:bg-neutral-900/45 dark:text-neutral-400 dark:hover:bg-primary/12 dark:hover:text-primary-strong"
          onClick={() => onLoadMore?.(column.id)}
          disabled={isLoadingMore}
          aria-busy={isLoadingMore}
        >
          {isLoadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          {LABEL_LOAD_MORE}
        </Button>
      ) : null}
    </WorkflowKanbanColumnShell>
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
        className="h-10 w-10 rounded-2xl border border-neutral-200/70 bg-neutral-100/90 text-neutral-800 shadow-sm hover:bg-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
        onClick={onClick}
        disabled={isAddingStage || !canCreateStage}
        aria-label={LABEL_ADD_STAGE}
      >
        {isAddingStage ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-5 w-5" />}
      </Button>
    </div>
  )
}
