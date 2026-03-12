'use client'

import React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { Deal } from './types'
import { LABEL_OVERDUE_BADGE, LABEL_VALUE_NOT_SET, ARIA_SELECT_DEAL } from './constants'
import { formatCurrencyValue } from '@/lib/currency'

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
  onSelect
}: {
  deal: Deal
  isSelected?: boolean
  onSelect?: (id: string, selected: boolean) => void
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

  const creatorName = deal.owner?.name || deal.owner?.email || '—'
  const contactName = deal.contact?.name || deal.contact?.email || '—'
  const valueFormatted =
    deal.value > 0
      ? formatCurrencyValue(deal.value / 100, deal.currency || 'USD', {
          locale: 'en-US',
          minimumFractionDigits: 0,
        })
      : null

  return (
    <Card
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={cn(
        'mb-2 shadow-sm  hover:shadow-md transition-shadow group relative cursor-pointer border-border bg-card py-2',
        isSelected && 'ring-2 ring-primary border-primary'
      )}
    >
      <CardContent className="p-3">
        {/* Qator 1: Bitim nomi – to‘liq kenglik, bitta qator */}
        <div className="flex items-center gap-2 mb-1.5 min-w-0">
          {onSelect && (
            <input
              data-deal-select="true"
              type="checkbox"
              checked={isSelected}
              onClick={(e) => {
                e.stopPropagation()
              }}
              onPointerDown={(e) => {
                e.stopPropagation()
              }}
              onChange={(e) => {
                e.stopPropagation()
                onSelect(deal.id, e.target.checked)
              }}
              className="w-4 h-4 shrink-0 rounded border-input text-primary focus:ring-primary bg-background"
              aria-label={`${deal.title} ${ARIA_SELECT_DEAL}`}
            />
          )}
          <h4
            className={cn(
              'text-sm font-semibold text-foreground uppercase hover:text-primary transition-colors truncate min-w-0',
              (deal.overdueTaskCount || 0) > 0 && 'pr-2'
            )}
            title={deal.title}
          >
            {deal.title}
          </h4>
          {(deal.overdueTaskCount || 0) > 0 && (
            <Badge variant="destructive" className="h-4 px-1 text-[9px] shrink-0 animate-pulse">
              {LABEL_OVERDUE_BADGE}
            </Badge>
          )}
        </div>

        {/* Qator 2: Bitimni yaratgan (owner) va bitim sanasi */}
        <div className="flex justify-between items-center gap-2 mb-1.5 text-[10px] text-muted-foreground">
          <span className="truncate min-w-0">{creatorName}</span>
          <span className="whitespace-nowrap shrink-0">{deal.date}</span>
        </div>

        {/* Qator 3: Kontakt ismi chapda, bitim qiymati o‘ngda */}
        <div className="flex justify-between items-center gap-2 pt-2 border-t border-border">
          <span className="text-xs truncate min-w-0">{contactName}</span>
          <span className="text-sm font-bold text-foreground shrink-0">
            {valueFormatted ?? (
              <span className="text-[10px] font-medium uppercase tracking-tighter text-muted-foreground">
                {LABEL_VALUE_NOT_SET}
              </span>
            )}
          </span>
        </div>

        {deal.tags && deal.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {deal.tags.map((tag, idx) => (
              <Badge
                key={idx}
                variant="secondary"
                className={cn(
                  'h-4 px-1 text-[9px] font-normal border-border bg-muted text-muted-foreground',
                  tag.color
                )}
              >
                {tag.label}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
