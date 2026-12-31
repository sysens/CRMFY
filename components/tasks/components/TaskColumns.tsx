/**
 * Task Columns Component
 * 
 * Vazifalar ustunlari (drag & drop bilan)
 */

'use client'

import React from 'react'
import type { HTMLAttributes } from 'react'
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  useDroppable,
  defaultDropAnimationSideEffects,
  type DropAnimation,
} from '@dnd-kit/core'
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { format } from 'date-fns'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import type { Task, TaskBucket, TaskColumn, TaskUpdatePayload } from '../types'
import { TaskCard } from '../TaskCard'
import { Button } from '@/components/ui/button'
import { saveColumnPrefs } from '../utils/columnPrefs'
import { bucketDueAt } from '../utils/dateUtils'
import { logger } from '@/lib/utils/logger'
import { resolveErrorToastMessage } from '@/lib/client/error-handling'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { WorkflowKanbanColumnShell, type WorkflowKanbanTone } from '@/components/kanban/WorkflowKanbanColumnShell'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import { WorkflowDragOverlay } from '@/components/kanban/WorkflowDragOverlay'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowAutoScroll,
  workflowCardCollisionDetection,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'
import { buildDragAccessibility } from '@/components/kanban/workflow-drag-accessibility'

interface SortableTaskItemProps {
  task: Task
  onCompleteToggle?: (task: Task, nextDone: boolean) => void
  onDelete?: (task: Task) => void
  onUpdate?: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
  isSelected: boolean
  onSelectToggle: (id: string) => void
  isHighlighted?: boolean
}

const SortableTaskItem = React.memo(function SortableTaskItem({
  task,
  onCompleteToggle,
  onDelete,
  onUpdate,
  isSelected,
  onSelectToggle,
  isHighlighted,
}: SortableTaskItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'Task', task },
  })
  const cardRef = useRef<HTMLDivElement | null>(null)
  // Activator — kartaning o'zi: ichidagi tugma va maydonlarda bosilgan Space/Enter sudrashni boshlamaydi
  const setCardRef = useCallback(
    (node: HTMLDivElement | null) => {
      cardRef.current = node
      setNodeRef(node)
      setActivatorNodeRef(node)
    },
    [setActivatorNodeRef, setNodeRef],
  )

  // Qidiruv yoki bildirishnomadagi havola orqali ochilgan vazifa ko'rinadigan joyga keltiriladi
  useEffect(() => {
    if (isHighlighted) cardRef.current?.scrollIntoView({ block: 'center', inline: 'center' })
  }, [isHighlighted])

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    // Barmoq bilan ustunni aylantirish ishlasin: sudrash bosib turgandan keyin boshlanadi (TouchSensor)
    touchAction: 'manipulation',
  }

  return (
    <div ref={setCardRef} style={style} {...attributes} {...listeners}>
      <TaskCard 
        task={task} 
        onCompleteToggle={onCompleteToggle} 
        onDelete={onDelete} 
        onUpdate={onUpdate}
        isSelected={isSelected}
        onSelectToggle={onSelectToggle}
        isHighlighted={isHighlighted}
      />
    </div>
  )
})

interface DroppableColumnBodyProps {
  column: TaskColumn
  children: React.ReactNode
}

function DroppableColumnBody({ column, children }: DroppableColumnBodyProps) {
  const { setNodeRef } = useDroppable({ id: column.id })

  return (
    <div ref={setNodeRef} className="min-h-25 flex-1 overflow-y-auto px-2 pb-4">
      {children}
    </div>
  )
}

interface ColumnProps {
  column: TaskColumn
  count: number
  collapsed: boolean
  dragHandleProps?: HTMLAttributes<HTMLDivElement>
  loadingMore: boolean
  onLoadMore: (columnId: string) => void
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  canDelete: (task: Task) => boolean
  canEdit: (task: Task) => boolean
  /** Berilmasa ustunni tahrirlab bo'lmaydi (hafta/oy — ustunlar kalendar kunlari) */
  onEditColumn?: (column: TaskColumn) => void
  onUpdate: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
  onToggleCollapsed: (id: string) => void
  selectedTaskIds: string[]
  onSelectToggle: (id: string) => void
  highlightId: string | null
}

const MemoizedColumn = React.memo(function MemoizedColumn({
  column,
  count,
  collapsed,
  dragHandleProps,
  loadingMore,
  onLoadMore,
  onCompleteToggle,
  onDelete,
  canDelete,
  canEdit,
  onEditColumn,
  onUpdate,
  onToggleCollapsed,
  selectedTaskIds,
  onSelectToggle,
  highlightId,
}: ColumnProps) {
  return (
    <WorkflowKanbanColumnShell
      accentColor={column.accentColor.startsWith('#') ? column.accentColor : undefined}
      className="h-full"
      collapsed={collapsed}
      count={count}
      dragHandleProps={dragHandleProps}
      emptyLabel="Bu ustunda hali vazifa yo'q."
      onCollapse={() => onToggleCollapsed(column.id)}
      onTitleClick={onEditColumn ? () => onEditColumn(column) : undefined}
      title={column.title}
      tone={resolveTaskColumnTone(column.id)}
      menuItems={
        onEditColumn
          ? [
              {
                icon: <Pencil className="h-4 w-4" />,
                label: 'Tahrirlash',
                onSelect: () => onEditColumn(column),
              },
            ]
          : undefined
      }
    >
      <DroppableColumnBody column={column}>
        <SortableContext items={column.tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-3">
            {column.tasks.map((task) => (
              <SortableTaskItem
                key={task.id}
                task={task}
                onCompleteToggle={canEdit(task) ? onCompleteToggle : undefined}
                onDelete={canDelete(task) ? onDelete : undefined}
                onUpdate={canEdit(task) ? onUpdate : undefined}
                isSelected={selectedTaskIds.includes(task.id)}
                onSelectToggle={onSelectToggle}
                isHighlighted={task.id === highlightId}
              />
            ))}
            {column.unloadedCount ? (
              <div className="space-y-2 rounded-xl border border-dashed border-border/70 px-3 py-2 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                <p>Yana {column.unloadedCount} ta vazifa yuklanmagan. Qidiruv va filtr faqat yuklanganlar ichida ishlaydi.</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg text-xs"
                  disabled={loadingMore}
                  onClick={() => onLoadMore(column.id)}
                >
                  {loadingMore ? 'Yuklanmoqda...' : "Ko'proq yuklash"}
                </Button>
              </div>
            ) : null}
          </div>
        </SortableContext>
      </DroppableColumnBody>
    </WorkflowKanbanColumnShell>
  )
})

function resolveTaskColumnTone(columnId: string): WorkflowKanbanTone {
  if (columnId === 'today') return 'success'
  if (columnId === 'overdue') return 'danger'
  if (columnId === 'tomorrow') return 'active'
  if (columnId.startsWith('date-')) return 'warning'
  return 'neutral'
}

/** Rangi hali tanlanmagan ustun taxtada ko'rinib turgan rangi (WORKFLOW_BOARD_COLORS dan) */
const TONE_COLORS: Record<WorkflowKanbanTone, string> = {
  neutral: '#737373',
  active: '#F97316',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
}

function resolveColumnColor(column: TaskColumn): string {
  return column.accentColor.startsWith('#') ? column.accentColor : TONE_COLORS[resolveTaskColumnTone(column.id)]
}

interface TaskColumnsProps {
  /** Ko'rsatiladigan (filtrlangan) ustunlar */
  columns: TaskColumn[]
  /** Filtrsiz to'liq ustunlar — tartib shulardan hisoblanadi, yashirilgan vazifalar o'rnini yo'qotmaydi */
  allColumns: TaskColumn[]
  /** Ustun nomi, rangi va tartibini o'zgartirish mumkinmi (faqat kunlik ko'rinish) */
  layoutEditable: boolean
  onRenameCustomStage: (stage: { title: string; date: string }) => void
  loadingMoreColumnId: string | null
  onLoadMore: (columnId: string) => void
  setColumns: React.Dispatch<React.SetStateAction<TaskColumn[]>>
  tasksById: Map<string, Task>
  findColumnId: (id: string) => string | undefined
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  canDelete: (task: Task) => boolean
  canEdit: (task: Task) => boolean
  onUpdate: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
  selectedTaskIds: string[]
  onSelectToggle: (id: string) => void
  highlightId: string | null
  onLoadColumns: () => Promise<void>
}

/** Bulk reorder endpoint bir so'rovda qabul qiladigan maksimal vazifalar soni */
const REORDER_CHUNK_SIZE = 100

/**
 * Ustunlar orasida ko'chirilganda faqat ko'chirilgan vazifaning SANASI o'zgaradi —
 * vaqti (soat:daqiqa) saqlanadi. Boshqa vazifalarning muddatiga tegilmaydi.
 */
export function computeMovedTaskDueAt(targetColumnId: TaskBucket, task: Task): string | null {
  const next = bucketDueAt(targetColumnId, task.dueAt)
  if (Number.isNaN(next.getTime())) return null
  return next.toISOString()
}

/** Ustun ichidagi yangi tartib — sortOrder sifatida saqlanadigan id'lar ketma-ketligi */
export function buildColumnSortOrderIds(tasks: Task[]): string[] {
  return tasks.map((task) => task.id)
}

async function assertSaved(response: Response) {
  if (response.ok) return
  const body = (await response.json().catch(() => null)) as { error?: string } | null
  throw new Error(body?.error || `Vazifani saqlashda xatolik (${response.status})`)
}

async function persistColumnOrder(ids: string[]) {
  let skipped = 0
  for (let offset = 0; offset < ids.length; offset += REORDER_CHUNK_SIZE) {
    const chunk = ids.slice(offset, offset + REORDER_CHUNK_SIZE)
    const response = await fetchWithCsrf('/api/tasks/bulk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: chunk, reorder: true, reorderOffset: offset }),
    })
    await assertSaved(response)
    const { count } = (await response.json().catch(() => ({}))) as { count?: number }
    skipped += chunk.length - (count ?? chunk.length)
  }
  // Server faqat tahrirlash huquqi bor vazifalar tartibini saqlaydi
  if (skipped > 0) {
    toast.info(`${skipped} ta vazifaning tartibi saqlanmadi: ularni tahrirlash huquqingiz yo'q`)
  }
}

async function persistMovedTaskDueAt(taskId: string, dueAt: string) {
  const response = await fetchWithCsrf(`/api/tasks/${taskId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dueAt }),
  })
  await assertSaved(response)
}

export function TaskColumns({
  columns,
  allColumns,
  layoutEditable,
  onRenameCustomStage,
  loadingMoreColumnId,
  onLoadMore,
  setColumns,
  tasksById,
  findColumnId,
  onCompleteToggle,
  onDelete,
  canDelete,
  canEdit,
  onUpdate,
  selectedTaskIds,
  onSelectToggle,
  highlightId,
  onLoadColumns,
}: TaskColumnsProps) {
  const [activeTask, setActiveTask] = useState<Task | null>(null)
  const [editingColumn, setEditingColumn] = useState<TaskColumn | null>(null)
  const [collapsedColumnIds, setCollapsedColumnIds] = useState<Set<string>>(new Set())
  const boardRef = useRef<HTMLDivElement | null>(null)

  // Oylik ko'rinish 1-kundan boshlanadi: ochilganda bugungi ustun ko'rinsin (har ko'rinish uchun taxta qayta yaratiladi)
  useEffect(() => {
    // Havoladagi vazifaga karta o'zi aylantiradi
    if (layoutEditable || (highlightId && tasksById.has(highlightId))) return
    const todayIndex = columns.findIndex((column) => column.id === `date-${format(new Date(), 'yyyy-MM-dd')}`)
    if (todayIndex > 0) boardRef.current?.children[todayIndex]?.scrollIntoView({ block: 'nearest', inline: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- faqat ochilganda, keyingi yangilanishlarda joyidan siljimaydi
  }, [])

  const toggleCollapsedColumn = (columnId: string) => {
    setCollapsedColumnIds((current) => {
      const next = new Set(current)
      if (next.has(columnId)) {
        next.delete(columnId)
      } else {
        next.add(columnId)
      }
      return next
    })
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // Telefonda barmoq surilsa ustun aylanadi, karta bosib turilgandan keyingina ko'tariladi
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const dragAccessibility = useMemo(
    () =>
      buildDragAccessibility(
        columns.map((column) => ({
          id: column.id,
          title: column.title,
          cards: column.tasks.map((task) => ({ id: task.id, title: task.title || 'Vazifa' })),
        }))
      ),
    [columns]
  )

  const applyLayout = (nextColumns: TaskColumn[]) => {
    setColumns(nextColumns)
    saveColumnPrefs(nextColumns)
  }

  const handleDragStart = (event: DragStartEvent) => {
    if (event.active.data.current?.type === 'WorkflowColumn') {
      return
    }
    const task = tasksById.get(String(event.active.id))
    if (task) setActiveTask(task)
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    // Saqlash tugashini kutmaydi: shu orada boshlangan yangi sudrashning kartasi o'chib qolmasin
    setActiveTask(null)
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null
    const activeColumnDragId = getWorkflowColumnId(activeId)
    const overColumnDragId = overId ? getWorkflowColumnId(overId) : null

    if (activeColumnDragId && overColumnDragId) {
      const activeIndex = allColumns.findIndex((column) => column.id === activeColumnDragId)
      const overIndex = allColumns.findIndex((column) => column.id === overColumnDragId)
      if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
        applyLayout(arrayMove(allColumns, activeIndex, overIndex))
      }
      return
    }

    const activeColumnId = findColumnId(activeId)
    // Ustunning bo'sh joyi yoki yig'ilgan ustun ustida over.id — `workflow-column:<id>`
    const overColumnId = overId ? findColumnId(overColumnDragId ?? overId) : null

    if (!activeColumnId || !overColumnId || !over) return

    if (activeColumnId === overColumnId) {
      const items = allColumns.find((column) => column.id === activeColumnId)?.tasks ?? []
      const activeIndex = items.findIndex((i) => i.id === activeId)
      const overTaskIndex = items.findIndex((i) => i.id === overId)
      // Ustunning o'ziga (kartalardan pastga) tashlansa — karta oxiriga o'tadi
      const overIndex = overTaskIndex >= 0 ? overTaskIndex : items.length - 1

      if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
        const reorderedTasks = arrayMove(items, activeIndex, overIndex)
        setColumns((prev) =>
          prev.map((column) => (column.id === activeColumnId ? { ...column, tasks: reorderedTasks } : column))
        )

        try {
          // Faqat tartib saqlanadi — vazifalarning muddati (dueAt) o'zgarmaydi
          await persistColumnOrder(buildColumnSortOrderIds(reorderedTasks))
        } catch (err) {
          logger.error('Vazifa tartibini saqlashda xatolik', err, { columnId: activeColumnId })
          toast.error(resolveErrorToastMessage(err, 'Vazifa tartibini saqlashda xatolik'))
        }
        await onLoadColumns()
      }
    } else {
      const sourceColumn = allColumns.find((column) => column.id === activeColumnId)
      const targetColumn = allColumns.find((column) => column.id === overColumnId)
      const movingTask = sourceColumn?.tasks.find((task) => task.id === activeId) ?? null

      if (!sourceColumn || !targetColumn || !movingTask) return

      const sourceTasks = sourceColumn.tasks.filter((task) => task.id !== activeId)
      const targetTasks = [...targetColumn.tasks]
      const targetIndex = targetTasks.findIndex((task) => task.id === overId)
      const insertAt = targetIndex >= 0 ? targetIndex : targetTasks.length
      targetTasks.splice(insertAt, 0, movingTask)

      setColumns((prev) =>
        prev.map((column) => {
          if (column.id === activeColumnId) {
            return { ...column, tasks: sourceTasks }
          }
          if (column.id === overColumnId) {
            return { ...column, tasks: targetTasks }
          }
          return column
        })
      )

      let failureText = "Vazifani ko'chirishda xatolik"
      try {
        const nextDueAt = computeMovedTaskDueAt(overColumnId as TaskBucket, movingTask)
        if (nextDueAt && new Date(nextDueAt).getTime() !== new Date(movingTask.dueAt).getTime()) {
          await persistMovedTaskDueAt(movingTask.id, nextDueAt)
        }
        failureText = "Vazifa ko'chirildi, lekin ustundagi tartibi saqlanmadi"
        // Manba ustunining tartibi o'zgarmaydi; faqat maqsad ustun tartibi saqlanadi
        await persistColumnOrder(buildColumnSortOrderIds(targetTasks))
      } catch (err) {
        logger.error('Vazifa ustunini o‘zgartirishda xatolik', err, {
          taskId: activeId,
          sourceBucket: activeColumnId,
          targetBucket: overColumnId,
        })
        toast.error(failureText, { description: resolveErrorToastMessage(err, "Internet aloqasini tekshiring") })
      }
      await onLoadColumns()
    }
  }

  const handleSaveColumnEdit = (value: WorkflowBoardEditValue) => {
    if (!editingColumn) return

    const currentIndex = allColumns.findIndex((column) => column.id === editingColumn.id)
    if (currentIndex >= 0) {
      const updatedColumns = allColumns.map((column) =>
        column.id === editingColumn.id
          ? {
              ...column,
              // Rang tanlanmagan bo'lsa ustun o'z rangida qoladi
              ...(value.color === resolveColumnColor(column) ? {} : { accentColor: value.color, headerTextColor: value.color }),
              title: value.title,
            }
          : column
      )

      const targetIndex = Math.max(0, Math.min(value.order, updatedColumns.length - 1))
      applyLayout(arrayMove(updatedColumns, currentIndex, targetIndex))
      if (editingColumn.id.startsWith('date-') && value.title !== editingColumn.title) {
        onRenameCustomStage({ title: value.title, date: editingColumn.id.slice('date-'.length) })
      }
    }
    setEditingColumn(null)
  }

  const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: '0.3' } },
    }),
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={workflowCardCollisionDetection}
      autoScroll={workflowAutoScroll}
      accessibility={dragAccessibility}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="min-h-60 flex-1 overflow-x-auto rounded-2xl border border-border/70 bg-neutral-50/20 dark:bg-neutral-950/20 backdrop-blur-xl">
        <div ref={boardRef} className="flex h-full min-w-max p-4 gap-4">
          <SortableContext
            items={columns.map((column) => workflowColumnSortableId(column.id))}
            strategy={horizontalListSortingStrategy}
          >
            {columns.map((col) => (
              <SortableWorkflowKanbanColumn key={col.id} id={col.id}>
                {(dragHandleProps) => (
                  <MemoizedColumn
                    column={col}
                    // Filtr yoqilganda faqat topilganlar sanaladi
                    count={col.tasks.length + (columns === allColumns ? col.unloadedCount ?? 0 : 0)}
                    collapsed={collapsedColumnIds.has(col.id)}
                    dragHandleProps={layoutEditable ? dragHandleProps : undefined}
                    loadingMore={loadingMoreColumnId === col.id}
                    onLoadMore={onLoadMore}
                    onCompleteToggle={onCompleteToggle}
                    onDelete={onDelete}
                    canDelete={canDelete}
                    canEdit={canEdit}
                    onEditColumn={layoutEditable ? setEditingColumn : undefined}
                    onUpdate={onUpdate}
                    onToggleCollapsed={toggleCollapsedColumn}
                    selectedTaskIds={selectedTaskIds}
                    onSelectToggle={onSelectToggle}
                    highlightId={highlightId}
                  />
                )}
              </SortableWorkflowKanbanColumn>
            ))}
          </SortableContext>
        </div>
      </div>
      <WorkflowDragOverlay dropAnimation={dropAnimation}>
        {activeTask ? (
          <TaskCard task={activeTask} onCompleteToggle={canEdit(activeTask) ? onCompleteToggle : undefined} />
        ) : null}
      </WorkflowDragOverlay>
      <WorkflowBoardEditDialog
        open={Boolean(editingColumn)}
        initialTitle={editingColumn?.title ?? ''}
        initialColor={editingColumn ? resolveColumnColor(editingColumn) : ''}
        initialOrder={editingColumn ? columns.findIndex((column) => column.id === editingColumn.id) : 0}
        onOpenChange={(open) => {
          if (!open) setEditingColumn(null)
        }}
        onSave={handleSaveColumnEdit}
      />
    </DndContext>
  )
}
