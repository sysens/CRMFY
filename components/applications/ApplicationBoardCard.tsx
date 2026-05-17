'use client'

import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'

import { WorkflowKanbanCard } from '@/components/kanban/WorkflowKanbanCard'
import { formatStageEnteredTime } from '@/components/kanban/stage-time'
import { buildPreferenceBadges, toWorkflowCustomer } from '@/components/kanban/workflow-kanban-utils'
import { cn } from '@/lib/utils'
import type { ApplicationBoardItem } from './application-board-types'

interface ApplicationBoardCardProps {
  application: ApplicationBoardItem
  onOpen: (application: ApplicationBoardItem) => void
  saving: boolean
}

function formatApplicationDate(application: ApplicationBoardItem): string {
  const value = application.submittedAt ?? application.createdAt
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Ariza'
  return date.toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short' })
}

export function ApplicationBoardCard({
  application,
  onOpen,
  saving,
}: ApplicationBoardCardProps) {
  const { attributes, isDragging, listeners, setNodeRef, transform } = useDraggable({
    id: application.id,
    disabled: saving,
  })
  const dragStyle = transform
    ? {
        transform: CSS.Translate.toString(transform),
      }
    : undefined
  const customer = {
    ...toWorkflowCustomer(application.contact, 'Nomsiz mijoz'),
    href: `/contacts/${application.contact.id}`,
  }

  return (
    <div
      ref={setNodeRef}
      style={dragStyle}
      className={cn(
        'touch-none cursor-grab active:cursor-grabbing',
        saving && 'cursor-wait opacity-70',
        isDragging && 'z-20 opacity-70 shadow-lg ring-2 ring-primary/40'
      )}
      onClick={() => {
        if (!saving) {
          onOpen(application)
        }
      }}
      {...listeners}
      {...attributes}
    >
      <WorkflowKanbanCard
        badges={buildPreferenceBadges({
          faculty: null,
          program: application.program,
          serviceType: { key: 'university', name: 'Universitet' },
          university: application.university,
        })}
        customer={customer}
        metrics={{
          documents: 1,
          mentions: application.paymentCount,
          tasksLabel: application.acceptedAt ? '1/1' : '0/1',
        }}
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
    </div>
  )
}
