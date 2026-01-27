'use client'

import React from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Deal } from './types'
import { useQueryClient } from '@tanstack/react-query'
import { LABEL_ID_PREFIX, LABEL_OVERDUE_BADGE, LABEL_VALUE_NOT_SET, ARIA_SELECT_DEAL } from './constants'

import { useDebounce } from '@/lib/client/hooks'

export const DealCard = ({ 
  deal, 
  isSelected, 
  onSelect 
}: { 
  deal: Deal; 
  isSelected?: boolean; 
  onSelect?: (id: string, selected: boolean) => void 
}) => {
  const queryClient = useQueryClient()
  const [isHovering, setIsHovering] = React.useState(false)
  
  // Debounce hover state to prevent spamming
  const debouncedHover = useDebounce(isHovering, 300)

  React.useEffect(() => {
    if (debouncedHover) {
      queryClient.prefetchQuery({
        queryKey: ['deal', deal.id],
        queryFn: async () => {
          const res = await fetch(`/api/deals/${deal.id}`)
          if (!res.ok) throw new Error('Failed to fetch deal')
          return res.json()
        },
        staleTime: 30000,
      })
    }
  }, [debouncedHover, deal.id, queryClient])

  const handleMouseEnter = () => setIsHovering(true)
  const handleMouseLeave = () => setIsHovering(false)

  // Type guard for status
  const statusObj = typeof deal.status === 'object' ? deal.status : null

  return (
    <Card 
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={cn(
        "mb-2 shadow-sm hover:shadow-md transition-shadow group relative cursor-pointer border-border bg-card",
        isSelected && "ring-2 ring-primary border-primary"
      )}
    >
      <CardContent className="p-3">
        <div className="flex justify-between items-start mb-1">
          <div className="flex items-center gap-2">
            {onSelect && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => {
                  e.stopPropagation()
                  onSelect(deal.id, e.target.checked)
                }}
                className="w-4 h-4 rounded border-input text-primary focus:ring-primary bg-background"
                aria-label={`${deal.title} ${ARIA_SELECT_DEAL}`}
              />
            )}
            <h4 className="text-sm font-semibold text-foreground uppercase leading-tight pr-4 hover:text-primary transition-colors">
              {deal.title}
            </h4>
          </div>
          <span className="text-[10px] text-muted-foreground whitespace-nowrap shrink-0">{deal.date}</span>
        </div>

          <div className="flex justify-between items-center mb-2">
            <span className="text-xs text-muted-foreground font-medium">
              {LABEL_ID_PREFIX} {deal.id.substring(deal.id.length - 6).toUpperCase()}
            </span>

            <div className="flex items-center gap-1">
              {statusObj && (
                <div className="flex items-center gap-1">
                  {statusObj.dotColor && (
                    <span className={cn('w-1.5 h-1.5 rounded-full', statusObj.dotColor)} />
                  )}
                  <span className={cn('text-[10px] font-medium', statusObj.color)}>{statusObj.label}</span>
                </div>
              )}
                {(deal.overdueTaskCount || 0) > 0 && (
                  <Badge variant="destructive" className="h-4 px-1 text-[9px] gap-1 animate-pulse">
                    {LABEL_OVERDUE_BADGE}
                  </Badge>
                )}
            </div>
          </div>

          <div className="flex items-center justify-between mt-2 pt-2 border-t border-border">
            <div className="flex items-center gap-2 flex-wrap">
              {deal.value > 0 ? (
                  <span className="text-sm font-bold text-foreground">
                    {new Intl.NumberFormat('uz-UZ', { style: 'currency', currency: deal.currency || 'USD', minimumFractionDigits: 0 }).format(deal.value / 100)}
                  </span>
                ) : (
                  <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-tighter">{LABEL_VALUE_NOT_SET}</span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {deal.tags?.map((tag, idx) => (
                <Badge
                  key={idx}
                  variant="secondary"
                  className={cn('h-4 px-1 text-[9px] font-normal border-border bg-muted text-muted-foreground', tag.color)}
                >
                  {tag.label}
                </Badge>
              ))}
            </div>
          </div>


      </CardContent>
    </Card>
  )
}
