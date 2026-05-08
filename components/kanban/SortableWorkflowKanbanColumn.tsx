"use client"

import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import type { HTMLAttributes, ReactNode } from "react"

export const workflowColumnSortableId = (id: string) => `workflow-column:${id}`

export function getWorkflowColumnId(sortableId: string): string | null {
  return sortableId.startsWith("workflow-column:")
    ? sortableId.slice("workflow-column:".length)
    : null
}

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
