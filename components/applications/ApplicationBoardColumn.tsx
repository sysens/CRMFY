'use client'

import { useDroppable } from '@dnd-kit/core'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { ApplicationBoardColumn as ApplicationBoardColumnType } from './application-board-types'
import { ApplicationBoardCard } from './ApplicationBoardCard'

interface ApplicationBoardColumnProps {
  column: ApplicationBoardColumnType
  savingApplicationId: string | null
}

export function ApplicationBoardColumn({
  column,
  savingApplicationId,
}: ApplicationBoardColumnProps) {
  const { isOver, setNodeRef } = useDroppable({ id: column.status })

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex h-full w-[340px] min-w-[340px] flex-col overflow-hidden rounded-xl border border-border/70 bg-card/80 transition-colors',
        isOver && 'border-primary/60 bg-primary/5'
      )}
    >
      <div className="border-b border-border/70 px-4 py-3" style={{ backgroundColor: `${column.color}18` }}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-foreground">{column.title}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              {column.stageType === 'won'
                ? 'Yakuniy bosqich'
                : column.stageType === 'lost'
                  ? 'Yopilgan bosqich'
                  : 'Faol bosqich'}
            </div>
          </div>
          <Badge variant="secondary">{column.applications.length}</Badge>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {column.applications.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/70 bg-background/60 px-4 py-10 text-center text-sm text-muted-foreground">
            Bu bosqichda ariza yo&apos;q.
          </div>
        ) : (
          column.applications.map((application) => (
            <ApplicationBoardCard
              key={application.id}
              application={application}
              saving={savingApplicationId === application.id}
            />
          ))
        )}
      </div>
    </div>
  )
}
