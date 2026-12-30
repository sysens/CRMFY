"use client"

import { closestCorners, pointerWithin, type CollisionDetection } from "@dnd-kit/core"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import type { HTMLAttributes, ReactNode } from "react"

export const workflowColumnSortableId = (id: string) => `workflow-column:${id}`

export function getWorkflowColumnId(sortableId: string): string | null {
  return sortableId.startsWith("workflow-column:")
    ? sortableId.slice("workflow-column:".length)
    : null
}

/**
 * Karta ko'rsatkich turgan ustunga tushadi. Oddiy `closestCorners` bo'sh yoki yig'ilgan
 * ustun o'rniga qo'shni ustundagi yaqinroq kartani tanlab yuboradi.
 */
export const workflowCardCollisionDetection: CollisionDetection = (args) => {
  const isColumn = (id: string | number) => getWorkflowColumnId(String(id)) !== null
  const columns = args.droppableContainers.filter((container) => isColumn(container.id))
  // Ustun faqat ustun bilan joy almashadi: qo'shni ustunning tanasi yoki kartasi nishon bo'lsa, ko'chirish indamay yo'qolardi
  if (isColumn(args.active.id)) return closestCorners({ ...args, droppableContainers: columns })
  const column = pointerWithin({ ...args, droppableContainers: columns }).at(0)
  const columnRect = column && args.droppableRects.get(column.id)
  if (!columnRect) return closestCorners(args)

  return closestCorners({
    ...args,
    droppableContainers: args.droppableContainers.filter((container) => {
      const rect = args.droppableRects.get(container.id)
      return rect && rect.left >= columnRect.left && rect.right <= columnRect.right
    }),
  })
}

/**
 * dnd-kit taxtani chetdagi 20% (~276px) da surib yuboradi, bu esa ko'rinib turgan oxirgi ustunning o'zi:
 * kartani o'sha yerda ushlab turishning o'zi uni boshqa bosqich ustiga olib borib qo'yardi.
 */
export const workflowAutoScroll = { threshold: { x: 0.08, y: 0.2 } }

interface SortableWorkflowKanbanColumnProps {
  children: (dragHandleProps: HTMLAttributes<HTMLDivElement>) => ReactNode
  id: string
}

export function SortableWorkflowKanbanColumn({
  children,
  id,
}: SortableWorkflowKanbanColumnProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: workflowColumnSortableId(id),
    data: { columnId: id, type: "WorkflowColumn" },
  })

  return (
    <div
      ref={setNodeRef}
      style={{
        opacity: isDragging ? 0.45 : 1,
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      {children({
        ...attributes,
        ...listeners,
        className: isDragging ? "cursor-grabbing" : "cursor-grab",
      })}
    </div>
  )
}
