'use client'

import React from 'react'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import type { Deal } from './types'
import { LABEL_OVERDUE_BADGE, LABEL_VALUE_NOT_SET, ARIA_SELECT_DEAL } from './constants'
import { formatCurrencyValue } from '@/lib/currency'
import { WorkflowKanbanCard } from '@/components/kanban/WorkflowKanbanCard'
import {
  buildPreferenceBadges,
  formatTaskRatio,
  toWorkflowCustomer,
  toWorkflowPerson,
} from '@/components/kanban/workflow-kanban-utils'
import { formatStageEnteredTime } from '@/components/kanban/stage-time'

import { useDebounce } from '@/lib/client/hooks'

const prefetchedDealIds = new Set<string>()

async function prefetchDealDetails(dealId: string): Promise<void> {
  if (prefetchedDealIds.has(dealId)) {
    return
  }

  prefetchedDealIds.add(dealId)
  try {
    const res = await fetch(`/api/deals/${dealId}`, { credentials: 'same-origin' })
    if (!res.ok) {
      prefetchedDealIds.delete(dealId)
    }
  } catch {
    prefetchedDealIds.delete(dealId)
  }
}

export const DealCard = ({
  deal,
  isSelected,
  onSelect,
  showEducationBadges = true,
}: {
  deal: Deal
  isSelected?: boolean
  onSelect?: (id: string, selected: boolean) => void
  /** Ta'lim moduli o'chirilgan bo'lsa universitet/fakultet/dastur badge'lari yashiriladi */
  showEducationBadges?: boolean
}) => {
  const [isHovering, setIsHovering] = React.useState(false)

  const debouncedHover = useDebounce(isHovering, 300)

  React.useEffect(() => {
    if (debouncedHover) {
      void prefetchDealDetails(deal.id)
    }
  }, [debouncedHover, deal.id])

  const handleMouseEnter = () => setIsHovering(true)
  const handleMouseLeave = () => setIsHovering(false)

  const valueFormatted =
    deal.value > 0
      ? formatCurrencyValue(deal.value / 100, deal.currency || 'USD', {
          locale: 'en-US',
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
        })
      : null
  const badges = buildPreferenceBadges({
    faculty: showEducationBadges ? deal.faculty : null,
    program: showEducationBadges ? deal.program : null,
    serviceType: deal.serviceType,
    university: showEducationBadges ? deal.university : null,
  })
  const owner = toWorkflowPerson(deal.owner ?? {}, "Mas'ul belgilanmagan", "Xodim")
  const customer = toWorkflowCustomer(deal.contact, "Mijoz biriktirilmagan")
  const customerWithLink = deal.contact?.id ? { ...customer, href: `/contacts/${deal.contact.id}` } : customer

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={cn(
        'relative cursor-pointer rounded-2xl',
        isSelected && 'ring-2 ring-primary border-primary'
      )}
    >
      {(deal.overdueTaskCount || 0) > 0 ? (
        <Badge variant="destructive" className="absolute left-3 top-3 z-10 h-5 px-1.5 text-[9px] shadow-sm">
          {LABEL_OVERDUE_BADGE}
        </Badge>
      ) : null}
      <WorkflowKanbanCard
        badges={[]}
        showFallbackBadge={false}
        className={cn((deal.overdueTaskCount || 0) > 0 && "pt-8")}
        titleBadges={badges.slice(0, 2)}
        corner={
          onSelect ? (
            <Checkbox
              data-deal-select="true"
              checked={isSelected}
              onClick={(e) => {
                e.stopPropagation()
              }}
              onPointerDown={(e) => {
                e.stopPropagation()
              }}
              onCheckedChange={(checked) => {
                onSelect(deal.id, checked === true)
              }}
              className="h-4 w-4 shrink-0 rounded border-input bg-neutral-50 dark:bg-neutral-950 text-primary focus:ring-primary"
              aria-label={`${deal.title} ${ARIA_SELECT_DEAL}`}
            />
          ) : null
        }
        customer={customerWithLink}
        metrics={{
          documents: deal.crmDocumentsCount ?? 0,
          mentions: deal.mentionCount ?? 0,
          tasksLabel: formatTaskRatio(deal.completedTaskCount ?? 0, deal.totalTaskCount ?? 0),
        }}
        owner={owner}
        title={deal.title}
        stageEnteredLabel={formatStageEnteredTime(deal.stageChangedAt ?? deal.createdAt)}
        valueLabel={valueFormatted ?? LABEL_VALUE_NOT_SET}
      />
    </div>
  )
}
