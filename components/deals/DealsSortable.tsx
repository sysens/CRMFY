'use client'

import React from 'react'
import { CSS } from '@dnd-kit/utilities'
import { useSortable } from '@dnd-kit/sortable'
import { useDroppable } from '@dnd-kit/core'
import type { Deal, DealColumn } from './types'
import { DealCard } from './DealCard'

interface SortableDealItemProps {
  deal: Deal
  isSelected: boolean
  onSelect?: (id: string, selected: boolean) => void
}

export function SortableDealItem({ deal, isSelected, onSelect }: SortableDealItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: deal.id,
    data: { type: 'Deal', deal },
  })

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    touchAction: 'none',
  }

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <DealCard deal={deal} isSelected={isSelected} onSelect={onSelect} />
    </div>
  )
}

interface DroppableColumnBodyProps {
  column: DealColumn
  children: React.ReactNode
}

export function DroppableColumnBody({ column, children }: DroppableColumnBodyProps) {
  const { setNodeRef } = useDroppable({ id: column.id })
  return (
    <div ref={setNodeRef} className="flex-1 overflow-y-auto px-2 custom-scrollbar pb-4 min-h-[100px] bg-[#060606]">
      {children}
    </div>
  )
}
