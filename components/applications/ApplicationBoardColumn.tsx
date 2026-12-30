'use client'

import { useDroppable } from '@dnd-kit/core'
import { Pencil } from 'lucide-react'

import { workflowColumnSortableId } from '@/components/kanban/SortableWorkflowKanbanColumn'
import { resolveKanbanTone, WorkflowKanbanColumnShell } from '@/components/kanban/WorkflowKanbanColumnShell'
import type {
  ApplicationBoardColumn as ApplicationBoardColumnType,
  ApplicationBoardItem,
} from './application-board-types'
import { ApplicationBoardCard } from './ApplicationBoardCard'

interface ApplicationBoardColumnProps {
  canDragApplications: boolean
  column: ApplicationBoardColumnType
  collapsed: boolean
  onApplicationClick: (application: ApplicationBoardItem) => void
  /** Berilmasa ustunda "Qo'shish" tugmasi ko'rsatilmaydi */
  onAddApplication?: (status: ApplicationBoardColumnType['status']) => void
  /** Berilmasa ustun nomi va rangini tahrirlab bo'lmaydi */
  onEditColumn?: (column: ApplicationBoardColumnType) => void
  onToggleCollapsed: (status: ApplicationBoardColumnType['status']) => void
  savingApplicationId: string | null
}

function resolveStageDescription(stageType: string): string {
  if (stageType === 'won') return 'Yakuniy bosqich'
  if (stageType === 'lost') return 'Yopilgan bosqich'
  return 'Faol bosqich'
}

export function ApplicationBoardColumn({
  canDragApplications,
  column,
  collapsed,
  onApplicationClick,
  onAddApplication,
  onEditColumn,
  onToggleCollapsed,
  savingApplicationId,
}: ApplicationBoardColumnProps) {
  const { isOver, setNodeRef } = useDroppable({ id: workflowColumnSortableId(column.status) })

  return (
    <div ref={setNodeRef}>
      <WorkflowKanbanColumnShell
        accentColor={column.color}
        // Bu doskada sahifaning o'zi aylanadi. Ustun ichida ham skroll qolsa, dnd-kit karta sudralganda doska
        // o'lchamini ustunniki bilan adashtirib, doskani oxirigacha surib yuboradi
        className="h-full min-h-[calc(100vh-16rem)] [&>.custom-scrollbar]:overflow-visible"
        collapsed={collapsed}
        count={column.applications.length}
        emptyLabel="Bu bosqichda ariza yo'q."
        isOver={isOver}
        onAdd={onAddApplication ? () => onAddApplication(column.status) : undefined}
        onCollapse={() => onToggleCollapsed(column.status)}
        onTitleClick={onEditColumn ? () => onEditColumn(column) : undefined}
        title={column.title}
        tone={resolveKanbanTone(column.stageType || column.color)}
        menuItems={[
          ...(onEditColumn
            ? [
                {
                  icon: <Pencil className="h-4 w-4" />,
                  label: 'Tahrirlash',
                  onSelect: () => onEditColumn(column),
                },
              ]
            : []),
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
              canDrag={canDragApplications}
              onOpen={onApplicationClick}
              saving={savingApplicationId === application.id}
            />
          ))}
        </div>
      </WorkflowKanbanColumnShell>
    </div>
  )
}
