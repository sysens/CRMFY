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
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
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
import { useState } from 'react'
import { Pencil } from 'lucide-react'
import type { Task, TaskBucket, TaskColumn, TaskUpdatePayload } from '../types'
import { TaskCard } from '../TaskCard'
import { bucketDueAt } from '../utils/dateUtils'
import { logger } from '@/lib/utils/logger'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { WorkflowKanbanColumnShell, type WorkflowKanbanTone } from '@/components/kanban/WorkflowKanbanColumnShell'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'

interface SortableTaskItemProps {
  task: Task
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  onUpdate: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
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
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'Task', task },
  })

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    touchAction: 'none',
  }

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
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
  collapsed: boolean
  dragHandleProps?: HTMLAttributes<HTMLDivElement>
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  onEditColumn: (column: TaskColumn) => void
  onUpdate: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
  onToggleCollapsed: (id: string) => void
  selectedTaskIds: string[]
  onSelectToggle: (id: string) => void
  highlightId: string | null
}

const MemoizedColumn = React.memo(function MemoizedColumn({
  column,
  collapsed,
  dragHandleProps,
  onCompleteToggle,
  onDelete,
  onEditColumn,
  onUpdate,
  onToggleCollapsed,
  selectedTaskIds,
  onSelectToggle,
  highlightId,
}: ColumnProps) {
  const count = column.totalCount ?? column.tasks.length
  const hiddenCount = Math.max(0, count - column.tasks.length)
  return (
    <WorkflowKanbanColumnShell
      accentColor={column.accentColor.startsWith('#') ? column.accentColor : undefined}
      className="h-full"
      collapsed={collapsed}
      count={count}
      dragHandleProps={dragHandleProps}
      emptyLabel="Bu ustunda hali vazifa yo'q."
      onCollapse={() => onToggleCollapsed(column.id)}
      onTitleClick={() => onEditColumn(column)}
      title={column.title}
      tone={resolveTaskColumnTone(column.id)}
      menuItems={[
        {
          icon: <Pencil className="h-4 w-4" />,
          label: 'Tahrirlash',
          onSelect: () => onEditColumn(column),
        },
      ]}
    >
      <DroppableColumnBody column={column}>
        <SortableContext items={column.tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-3">
            {column.tasks.map((task) => (
              <SortableTaskItem
                key={task.id}
                task={task}
                onCompleteToggle={onCompleteToggle}
                onDelete={onDelete}
                onUpdate={onUpdate}
                isSelected={selectedTaskIds.includes(task.id)}
                onSelectToggle={onSelectToggle}
                isHighlighted={task.id === highlightId}
              />
            ))}
            {hiddenCount > 0 ? (
              <p className="rounded-xl border border-dashed border-border/70 px-3 py-2 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                Yana {hiddenCount} ta vazifa ko&apos;rsatilmagan. Qidiruv yoki filtrdan foydalaning.
              </p>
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

interface TaskColumnsProps {
  columns: TaskColumn[]
  setColumns: React.Dispatch<React.SetStateAction<TaskColumn[]>>
  tasksById: Map<string, Task>
  findColumnId: (id: string) => string | undefined
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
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

async function persistColumnOrder(ids: string[]) {
  for (let offset = 0; offset < ids.length; offset += REORDER_CHUNK_SIZE) {
    const response = await fetchWithCsrf('/api/tasks/bulk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: ids.slice(offset, offset + REORDER_CHUNK_SIZE),
        reorder: true,
        reorderOffset: offset,
      }),
    })
    if (!response.ok) {
      throw new Error(`Task reorder failed with status ${response.status}`)
    }
  }
}

async function persistMovedTaskDueAt(taskId: string, dueAt: string) {
  const response = await fetchWithCsrf(`/api/tasks/${taskId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dueAt }),
  })
  if (!response.ok) {
    throw new Error(`Task move failed with status ${response.status}`)
  }
}

export function TaskColumns({
  columns,
  setColumns,
  tasksById,
  findColumnId,
  onCompleteToggle,
  onDelete,
  onUpdate,
  selectedTaskIds,
  onSelectToggle,
  highlightId,
  onLoadColumns,
}: TaskColumnsProps) {
  const [activeTask, setActiveTask] = useState<Task | null>(null)
  const [editingColumn, setEditingColumn] = useState<TaskColumn | null>(null)
  const [collapsedColumnIds, setCollapsedColumnIds] = useState<Set<string>>(new Set())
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
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleDragStart = (event: DragStartEvent) => {
    if (event.active.data.current?.type === 'WorkflowColumn') {
      return
    }
    const task = tasksById.get(String(event.active.id))
    if (task) setActiveTask(task)
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null
    const activeColumnDragId = getWorkflowColumnId(activeId)
    const overColumnDragId = overId ? getWorkflowColumnId(overId) : null

    if (activeColumnDragId && overColumnDragId) {
      if (activeColumnDragId !== overColumnDragId) {
        setColumns((current) => {
          const activeIndex = current.findIndex((column) => column.id === activeColumnDragId)
          const overIndex = current.findIndex((column) => column.id === overColumnDragId)
          if (activeIndex < 0 || overIndex < 0) return current
          return arrayMove(current, activeIndex, overIndex)
        })
      }
      setActiveTask(null)
      return
    }

    const activeColumnId = findColumnId(activeId)
    const overColumnId = overId ? findColumnId(overId) : null

    if (!activeColumnId || !overColumnId || !over) {
      setActiveTask(null)
      return
    }

    if (activeColumnId === overColumnId) {
      const columnIndex = columns.findIndex((c) => c.id === activeColumnId)
      const items = columns[columnIndex]?.tasks ?? []
      const activeIndex = items.findIndex((i) => i.id === activeId)
      const overIndex = items.findIndex((i) => i.id === overId)

      if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
        const reorderedTasks = arrayMove(items, activeIndex, overIndex)
        setColumns((prev) => {
          const newCols = [...prev]
          newCols[columnIndex] = {
            ...newCols[columnIndex],
            tasks: reorderedTasks,
          }
          return newCols
        })

        try {
          // Faqat tartib saqlanadi — vazifalarning muddati (dueAt) o'zgarmaydi
          await persistColumnOrder(buildColumnSortOrderIds(reorderedTasks))
          await onLoadColumns()
        } catch (err) {
          logger.error('Vazifa tartibini saqlashda xatolik', err, { columnId: activeColumnId })
          await onLoadColumns()
        }
      }
    } else {
      const sourceColumn = columns.find((column) => column.id === activeColumnId)
      const targetColumn = columns.find((column) => column.id === overColumnId)
      const movingTask = sourceColumn?.tasks.find((task) => task.id === activeId) ?? null

      if (!sourceColumn || !targetColumn || !movingTask) {
        setActiveTask(null)
        return
      }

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

      try {
        const nextDueAt = computeMovedTaskDueAt(overColumnId as TaskBucket, movingTask)
        if (nextDueAt && new Date(nextDueAt).getTime() !== new Date(movingTask.dueAt).getTime()) {
          await persistMovedTaskDueAt(movingTask.id, nextDueAt)
        }
        // Manba ustunining tartibi o'zgarmaydi; faqat maqsad ustun tartibi saqlanadi
        await persistColumnOrder(buildColumnSortOrderIds(targetTasks))
        await onLoadColumns()
      } catch (err) {
        logger.error('Vazifa ustunini o‘zgartirishda xatolik', err, {
          taskId: activeId,
          sourceBucket: activeColumnId,
          targetBucket: overColumnId,
        })
        await onLoadColumns()
      }
    }

    setActiveTask(null)
  }

  const handleSaveColumnEdit = (value: WorkflowBoardEditValue) => {
    if (!editingColumn) return

    setColumns((current) => {
      const currentIndex = current.findIndex((column) => column.id === editingColumn.id)
      if (currentIndex < 0) return current

      const updatedColumns = current.map((column) =>
        column.id === editingColumn.id
          ? {
              ...column,
              accentColor: value.color,
              headerTextColor: value.color,
              title: value.title,
            }
          : column
      )

      const targetIndex = Math.max(0, Math.min(value.order, updatedColumns.length - 1))
      return arrayMove(updatedColumns, currentIndex, targetIndex)
    })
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
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex-1 overflow-x-auto rounded-2xl border border-border/70 bg-neutral-50/20 dark:bg-neutral-950/20 backdrop-blur-xl">
        <div className="flex h-full min-w-max p-4 gap-4">
          <SortableContext
            items={columns.map((column) => workflowColumnSortableId(column.id))}
            strategy={horizontalListSortingStrategy}
          >
            {columns.map((col) => (
              <SortableWorkflowKanbanColumn key={col.id} id={col.id}>
                {(dragHandleProps) => (
                  <MemoizedColumn
                    column={col}
                    collapsed={collapsedColumnIds.has(col.id)}
                    dragHandleProps={dragHandleProps}
                    onCompleteToggle={onCompleteToggle}
                    onDelete={onDelete}
                    onEditColumn={setEditingColumn}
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
      <DragOverlay dropAnimation={dropAnimation}>
        {activeTask ? <TaskCard task={activeTask} /> : null}
      </DragOverlay>
      <WorkflowBoardEditDialog
        open={Boolean(editingColumn)}
        initialTitle={editingColumn?.title ?? ''}
        initialColor={editingColumn?.accentColor.startsWith('#') ? editingColumn.accentColor : '#FF7A3F'}
        initialOrder={editingColumn ? columns.findIndex((column) => column.id === editingColumn.id) : 0}
        onOpenChange={(open) => {
          if (!open) setEditingColumn(null)
        }}
        onSave={handleSaveColumnEdit}
      />
    </DndContext>
  )
}
