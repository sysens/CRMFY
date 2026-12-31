"use client"

import { closestCorners, type ClientRect, type CollisionDetection, type KeyboardCoordinateGetter } from "@dnd-kit/core"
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
  // Klaviaturada ko'rsatkich yo'q
  const pointerX = args.pointerCoordinates?.x
  if (pointerX === undefined) return closestCorners(args)
  // Ustunlar orasida ham ustun faqat ko'rsatkichga qarab tanlanadi: eng yaqin kartaga qaralsa,
  // karta ko'chgan zahoti nishon eski ustunga qaytib, doska cheksiz qayta chizilardi
  const distance = (rect: ClientRect) => Math.max(rect.left - pointerX, pointerX - rect.right, 0)
  const columnRect = columns
    .flatMap((container) => args.droppableRects.get(container.id) ?? [])
    .sort((left, right) => distance(left) - distance(right))
    .at(0)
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
 * Klaviaturada chap/o'ng strelka kartani to'g'ri qo'shni ustunga o'tkazadi (dnd-kit odatda 25px dan suradi).
 * `sortableKeyboardCoordinates` faqat `useSortable` kartalarda ishlaydi, `useDraggable` kartaga shu kerak.
 */
export const workflowColumnKeyboardCoordinates: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  const step = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0
  const { collisionRect, droppableContainers, droppableRects, over } = context
  if (!step || !collisionRect) return undefined
  event.preventDefault()

  const columns = droppableContainers
    .getEnabled()
    .flatMap(({ id }) => {
      const rect = getWorkflowColumnId(String(id)) === null ? undefined : droppableRects.get(id)
      return rect ? [{ id, rect }] : []
    })
    .sort((left, right) => left.rect.left - right.rect.left)
  const target = columns[columns.findIndex(({ id }) => id === over?.id) + step]
  if (!target) return undefined

  // Ustun markazi: yig'ilgan tor ustun ham kengroq qo'shnisidan yaqin bo'lib chiqadi
  return { x: target.rect.left + (target.rect.width - collisionRect.width) / 2, y: currentCoordinates.y }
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
