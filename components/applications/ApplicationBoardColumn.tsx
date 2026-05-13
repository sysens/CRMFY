'use client'

import { useDroppable } from '@dnd-kit/core'
import type { HTMLAttributes } from 'react'
import { Pencil } from 'lucide-react'

import { resolveKanbanTone, WorkflowKanbanColumnShell } from '@/components/kanban/WorkflowKanbanColumnShell'
import type {
  ApplicationBoardColumn as ApplicationBoardColumnType,
  ApplicationBoardItem,
} from './application-board-types'
import { ApplicationBoardCard } from './ApplicationBoardCard'

interface ApplicationBoardColumnProps {
  column: ApplicationBoardColumnType
  collapsed: boolean
  dragHandleProps?: HTMLAttributes<HTMLDivElement>
  onApplicationClick: (application: ApplicationBoardItem) => void
  onAddApplication: (status: ApplicationBoardColumnType['status']) => void
  onEditColumn: (column: ApplicationBoardColumnType) => void
  onToggleCollapsed: (status: ApplicationBoardColumnType['status']) => void
  savingApplicationId: string | null
}

function resolveStageDescription(stageType: string): string {
  if (stageType === 'won') return 'Yakuniy bosqich'
  if (stageType === 'lost') return 'Yopilgan bosqich'
  return 'Faol bosqich'
}

export function ApplicationBoardColumn({
  column,
  collapsed,
  dragHandleProps,
  onApplicationClick,
  onAddApplication,
  onEditColumn,
  onToggleCollapsed,
  savingApplicationId,
}: ApplicationBoardColumnProps) {
  const { isOver, setNodeRef } = useDroppable({ id: column.status })

  return (
    <div ref={setNodeRef}>
      <WorkflowKanbanColumnShell
        accentColor={column.color}
        className="h-full min-h-[calc(100vh-16rem)]"
        collapsed={collapsed}
        count={column.applications.length}
        dragHandleProps={dragHandleProps}
        emptyLabel="Bu bosqichda ariza yo'q."
        isOver={isOver}
        onAdd={() => onAddApplication(column.status)}
        onCollapse={() => onToggleCollapsed(column.status)}
        onTitleClick={() => onEditColumn(column)}
        title={column.title}
        tone={resolveKanbanTone(column.stageType || column.color)}
        menuItems={[
          {
            icon: <Pencil className="h-4 w-4" />,
            label: 'Tahrirlash',
            onSelect: () => onEditColumn(column),
          },
          {
            disabled: true,
            label: resolveStageDescription(column.stageType),
            onSelect: () => {},
          },
        ]}
      >
        <div className="space-y-3">
          {column.applications.map((application) => (
            <ApplicationBoardCard
              key={application.id}
              application={application}
              onOpen={onApplicationClick}
              saving={savingApplicationId === application.id}
            />
          ))}
        </div>
      </WorkflowKanbanColumnShell>
    </div>
  )
}
