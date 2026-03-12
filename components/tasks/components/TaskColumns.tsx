/**
 * Task Columns Component
 * 
 * Vazifalar ustunlari (drag & drop bilan)
 */

'use client'

import React from 'react'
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
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useState } from 'react'
import type { Task, TaskBucket, TaskColumn } from '../types'
import { TaskCard } from '../TaskCard'
import { bucketDueAt } from '../utils/dateUtils'
import { logger } from '@/lib/utils/logger'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

interface SortableTaskItemProps {
  task: Task
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  onUpdate: (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>) => Promise<void>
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
    <div ref={setNodeRef} className="min-h-[100px] flex-1 overflow-y-auto px-2 pb-4">
      {children}
    </div>
  )
}

interface StaticColumnBodyProps {
  children: React.ReactNode
}

function StaticColumnBody({ children }: StaticColumnBodyProps) {
  return <div className="min-h-[100px] flex-1 overflow-y-auto px-2 pb-4">{children}</div>
}

interface ColumnProps {
  column: TaskColumn
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  onUpdate: (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>) => Promise<void>
  selectedTaskIds: string[]
  onSelectToggle: (id: string) => void
  highlightId: string | null
}

const MemoizedColumn = React.memo(function MemoizedColumn({
  column,
  onCompleteToggle,
  onDelete,
  onUpdate,
  selectedTaskIds,
  onSelectToggle,
  highlightId,
}: ColumnProps) {
  const count = column.tasks.length
  return (
    <Card className="flex h-full w-[300px] flex-col border-border/70 bg-card/95 shadow-sm xl:w-[350px] p-0">
      <CardHeader className={cn(`flex items-center justify-center py-2`, column.accentColor)}>
        <div className={`flex items-center justify-between gap-3`}>
          <CardTitle className="text-xs font-semibold uppercase tracking-[0.18em] text-foreground/90">
            {column.title}
          </CardTitle>
          <Badge variant="secondary">{count} ta</Badge>
        </div>
      </CardHeader>
      <DroppableColumnBody column={column}>
        <CardContent className="p-3 pt-3">
          <SortableContext items={column.tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            {column.tasks.length > 0 ? (
              column.tasks.map((task) => (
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
              ))
            ) : (
              <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-8 text-center text-sm text-muted-foreground">
                Bu ustunda hali vazifa yo&apos;q.
              </div>
            )}
          </SortableContext>
        </CardContent>
      </DroppableColumnBody>
    </Card>
  )
})

interface TaskColumnsProps {
  columns: TaskColumn[]
  setColumns: React.Dispatch<React.SetStateAction<TaskColumn[]>>
  tasksById: Map<string, Task>
  findColumnId: (id: string) => string | undefined
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  onUpdate: (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>) => Promise<void>
  selectedTaskIds: string[]
  onSelectToggle: (id: string) => void
  highlightId: string | null
  onLoadColumns: () => Promise<void>
}

export interface TaskOrderUpdate {
  id: string
  dueAt: string
}

export function buildColumnOrderUpdates(columnId: TaskBucket, tasks: Task[]): TaskOrderUpdate[] {
  if (tasks.length === 0) return []

  const baseDueAt = bucketDueAt(columnId, tasks[0].dueAt)
  baseDueAt.setSeconds(0, 0)

  return tasks.map((task, index) => {
    const nextDueAt = new Date(baseDueAt)
    nextDueAt.setMinutes(baseDueAt.getMinutes() + index)
    return {
      id: task.id,
      dueAt: nextDueAt.toISOString(),
    }
  })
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
  const hasDraggableTasks = columns.some((column) => column.tasks.length > 0)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleDragStart = (event: DragStartEvent) => {
    const task = tasksById.get(String(event.active.id))
    if (task) setActiveTask(task)
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null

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
          const updates = buildColumnOrderUpdates(activeColumnId as TaskBucket, reorderedTasks)
          await Promise.all(
            updates.map((update) =>
              fetchWithCsrf(`/api/tasks/${update.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dueAt: update.dueAt }),
              })
            )
          )
          await onLoadColumns()
        } catch (err) {
          logger.error('Vazifa tartibini saqlashda xatolik', err, { columnId: activeColumnId })
          await onLoadColumns()
        }
      }
    } else {
      setColumns((prev) => {
        const sourceIndex = prev.findIndex((c) => c.id === activeColumnId)
        const targetIndex = prev.findIndex((c) => c.id === overColumnId)
        if (sourceIndex === -1 || targetIndex === -1) return prev
        
        const sourceTasks = prev[sourceIndex].tasks
        const moving = sourceTasks.find((t) => t.id === activeId)
        if (!moving) return prev
        
        const targetTasks = prev[targetIndex].tasks
        const overIndex = targetTasks.findIndex((t) => t.id === overId)
        const insertAt = overIndex >= 0 ? overIndex : targetTasks.length

        const newSource = sourceTasks.filter((t) => t.id !== activeId)
        const newTarget = [...targetTasks]
        newTarget.splice(insertAt, 0, moving)

        const newCols = [...prev]
        newCols[sourceIndex] = { ...prev[sourceIndex], tasks: newSource }
        newCols[targetIndex] = { ...prev[targetIndex], tasks: newTarget }
        return newCols
      })

      const task = tasksById.get(activeId)
      if (task) {
        try {
          const nextDueAt = bucketDueAt(overColumnId as TaskBucket, task.dueAt)
          await fetchWithCsrf(`/api/tasks/${task.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dueAt: nextDueAt.toISOString() }),
          })
          await onLoadColumns()
        } catch (err) {
          logger.error('Vazifa sanasini yangilashda xatolik', err, { taskId: activeId, targetBucket: overColumnId })
          await onLoadColumns()
        }
      }
    }

    setActiveTask(null)
  }

  const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: '0.3' } },
    }),
  }

  if (!hasDraggableTasks) {
    return (
      <div className="flex-1 overflow-x-auto rounded-xl border border-border/70 bg-muted/20">
        <div className="flex h-full min-w-max gap-4 p-4">
          {columns.map((column) => (
            <Card key={column.id} className="flex h-full w-[300px] flex-col border-border/70 bg-card/95 p-0 shadow-sm xl:w-[350px]">
              <CardHeader className={cn('flex items-center justify-center py-2', column.accentColor)}>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-xs font-semibold uppercase tracking-[0.18em] text-foreground/90">
                    {column.title}
                  </CardTitle>
                  <Badge variant="secondary">0 ta</Badge>
                </div>
              </CardHeader>
              <StaticColumnBody>
                <CardContent className="p-3 pt-3">
                  <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-8 text-center text-sm text-muted-foreground">
                    Bu ustunda hali vazifa yo&apos;q.
                  </div>
                </CardContent>
              </StaticColumnBody>
            </Card>
          ))}
        </div>
      </div>
    )
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex-1 overflow-x-auto rounded-xl border border-border/70 bg-muted/20">
        <div className="flex h-full min-w-max p-4 gap-4">
          {columns.map((col) => (
            <MemoizedColumn
              key={col.id}
              column={col}
              onCompleteToggle={onCompleteToggle}
              onDelete={onDelete}
              onUpdate={onUpdate}
              selectedTaskIds={selectedTaskIds}
              onSelectToggle={onSelectToggle}
              highlightId={highlightId}
            />
          ))}
        </div>
      </div>
      <DragOverlay dropAnimation={dropAnimation}>
        {activeTask ? <TaskCard task={activeTask} /> : null}
      </DragOverlay>
    </DndContext>
  )
}
