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
  showEducationBadges?: boolean
  /** Bitimni tahrirlash huquqi yo'q: karta sudralmaydi, faqat ochiladi */
  dragDisabled?: boolean
}

export function SortableDealItem({ deal, isSelected, onSelect, showEducationBadges, dragDisabled = false }: SortableDealItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: deal.id,
    data: { type: 'Deal', deal },
    disabled: dragDisabled,
  })

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    // Barmoq bilan ustunni aylantirish ishlasin: sudrash bosib turgandan keyin boshlanadi (TouchSensor)
    touchAction: 'manipulation',
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      // Surib bo'lmaydigan karta ham bosilganda ochiladi
      aria-disabled={undefined}
      onKeyDown={(event) => {
        // Karta ichidagi belgilash katagi va havola o'z klavishlarini o'zi boshqaradi
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' && !isDragging) event.currentTarget.click()
        else listeners?.onKeyDown?.(event)
      }}
    >
      <DealCard
        deal={deal}
        isSelected={isSelected}
        onSelect={onSelect}
        showEducationBadges={showEducationBadges}
      />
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
    <div ref={setNodeRef} className="min-h-25">
      {children}
    </div>
  )
}
