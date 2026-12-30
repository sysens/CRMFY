'use client'

import { useDraggable } from '@dnd-kit/core'

import { WorkflowKanbanCard } from '@/components/kanban/WorkflowKanbanCard'
import { formatStageEnteredTime } from '@/components/kanban/stage-time'
import { buildPreferenceBadges, toWorkflowCustomer } from '@/components/kanban/workflow-kanban-utils'
import { formatUzDate } from '@/lib/shared/uz-date'
import { cn } from '@/lib/utils'
import type { ApplicationBoardItem } from './application-board-types'

interface ApplicationBoardCardProps {
  application: ApplicationBoardItem
  canDrag: boolean
  onOpen: (application: ApplicationBoardItem) => void
  saving: boolean
}

function formatApplicationDate(application: ApplicationBoardItem): string {
  const value = application.submittedAt ?? application.createdAt
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Ariza'
  return formatUzDate(date)
}

export function ApplicationCard({ application }: { application: ApplicationBoardItem }) {
  const customer = {
    ...toWorkflowCustomer(application.contact, 'Nomsiz mijoz'),
    href: `/contacts/${application.contact.id}`,
  }

  return (
    <WorkflowKanbanCard
      badges={buildPreferenceBadges({
        faculty: null,
        program: application.program,
        serviceType: { key: 'university', name: 'Universitet' },
        university: application.university,
      })}
      customer={customer}
      metrics={{ payments: application.paymentCount }}
      owner={{
        avatarUrl: null,
        initials: 'HB',
        name: "Hujjatlar bo'limi",
        role: "Mas'ul bo'lim",
      }}
      title={application.contact.name || application.program.name || 'Nomsiz ariza'}
      stageEnteredLabel={formatStageEnteredTime(application.statusChangedAt)}
      valueLabel={formatApplicationDate(application)}
    />
  )
}

export function ApplicationBoardCard({
  application,
  canDrag,
  onOpen,
  saving,
}: ApplicationBoardCardProps) {
  // Sudralayotgan nusxani doskadagi WorkflowDragOverlay chizadi: ustun chetidan chiqqan kartani kesib qo'yadi
  const { attributes, isDragging, listeners, setNodeRef } = useDraggable({
    id: application.id,
    disabled: saving || !canDrag,
  })

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'touch-manipulation',
        canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
        saving && 'cursor-wait opacity-70',
        isDragging && 'opacity-30'
      )}
      onClick={() => {
        if (!saving) {
          onOpen(application)
        }
      }}
      {...listeners}
      {...attributes}
      // Surib bo'lmaydigan karta ham bosilganda ochiladi
      aria-disabled={saving}
      onKeyDown={(event) => {
        // Karta ichidagi havola o'z klavishlarini o'zi boshqaradi
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' && !isDragging) {
          // Aks holda shu bosishning o'zi ochilgan oynadagi birinchi tugmani ham bosadi
          event.preventDefault()
          event.currentTarget.click()
        } else {
          listeners?.onKeyDown?.(event)
        }
      }}
    >
      <ApplicationCard application={application} />
    </div>
  )
}
