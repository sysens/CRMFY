'use client'

import { useState, useCallback, useEffect, useMemo } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import {
  CONFIRM_DELETE_DEALS_TEXT,
  DEAL_ERROR_TEXT,
  SUCCESS_DEAL_DELETED,
  SUCCESS_DEALS_MOVED,
  ERROR_BULK_ACTION_FAILED,
  ERROR_NETWORK,
  LABEL_DELETE_ACTION,
  LABEL_CANCEL_ACTION,
} from '../constants'

interface UseBulkActionsReturn {
  selectedDeals: Set<string>
  toggleDealSelection: (id: string, selected: boolean) => void
  clearSelection: () => void
  handleBulkAction: (action: 'delete' | 'move', targetStageId?: string) => Promise<void>
  isBulkMoving: boolean
  isBulkDeleting: boolean
}

interface DealIdLookup {
  has: (id: string) => boolean
}

export function useBulkActions(
  onSuccess: () => Promise<void>,
  canSelectDeals: boolean,
  /** Boardda hozir mavjud bitimlar. Berilsa, boarddan yo'qolgan bitimlar tanlovdan chiqariladi. */
  availableDealIds?: DealIdLookup
): UseBulkActionsReturn {
  const [rawSelectedDeals, setSelectedDeals] = useState<Set<string>>(new Set())
  const [isBulkMoving, setIsBulkMoving] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)

  // Refetch/ustunlar o'zgargandan keyin boardda yo'q bitimlar tanlovda qolmasligi kerak.
  const selectedDeals = useMemo(() => {
    if (!availableDealIds || rawSelectedDeals.size === 0) return rawSelectedDeals
    const pruned = Array.from(rawSelectedDeals).filter((id) => availableDealIds.has(id))
    return pruned.length === rawSelectedDeals.size ? rawSelectedDeals : new Set(pruned)
  }, [availableDealIds, rawSelectedDeals])

  useEffect(() => {
    if (!canSelectDeals && rawSelectedDeals.size > 0) {
      setSelectedDeals(new Set())
    }
  }, [canSelectDeals, rawSelectedDeals.size])

  const toggleDealSelection = useCallback((id: string, selected: boolean) => {
    if (!canSelectDeals) return

    setSelectedDeals(prev => {
      const next = new Set(
        availableDealIds ? Array.from(prev).filter((existingId) => availableDealIds.has(existingId)) : prev
      )
      if (selected) next.add(id)
      else next.delete(id)
      return next
    })
  }, [availableDealIds, canSelectDeals])

  const clearSelection = useCallback(() => {
    setSelectedDeals(new Set())
  }, [])

  const handleBulkAction = useCallback(async (action: 'delete' | 'move', targetStageId?: string) => {
    if (!canSelectDeals) return
    if (selectedDeals.size === 0) return
    
    if (action === 'delete') {
      // Use toast with confirmation instead of window.confirm
      toast.warning(CONFIRM_DELETE_DEALS_TEXT(selectedDeals.size), {
        action: {
          label: LABEL_DELETE_ACTION,
          onClick: async () => {
            setIsBulkDeleting(true)
            try {
              const res = await fetchWithCsrf('/api/deals/bulk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ids: Array.from(selectedDeals),
                  action: 'delete'
                })
              })
              if (res.ok) {
                toast.success(`${selectedDeals.size} ${SUCCESS_DEAL_DELETED}`)
                clearSelection()
                await onSuccess()
              } else {
                const payload = (await res.json().catch(() => ({}))) as { error?: string }
                toast.error(DEAL_ERROR_TEXT[payload.error ?? ''] ?? (payload.error || ERROR_BULK_ACTION_FAILED))
              }
            } catch (err) {
              Sentry.captureException(err, {
                tags: { component: 'DealsBoard', action: 'bulk-delete' },
              })
              toast.error(ERROR_NETWORK)
            } finally {
              setIsBulkDeleting(false)
            }
          }
        },
        cancel: {
          label: LABEL_CANCEL_ACTION,
          onClick: () => {}
        }
      })
      return
    }

    if (action === 'move') {
      setIsBulkMoving(true)
      
      try {
        const res = await fetchWithCsrf('/api/deals/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ids: Array.from(selectedDeals),
            action,
            stageId: targetStageId
          })
        })

        if (res.ok) {
          toast.success(`${selectedDeals.size} ${SUCCESS_DEALS_MOVED}`)
          setSelectedDeals(new Set())
          await onSuccess()
        } else {
          const err = await res.json()
          toast.error(DEAL_ERROR_TEXT[err.error] ?? (err.error || ERROR_BULK_ACTION_FAILED))
        }
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'DealsBoard', action: 'bulk-action' },
          extra: { action, targetStageId, selectedCount: selectedDeals.size },
        })
        toast.error(ERROR_NETWORK)
      } finally {
        setIsBulkMoving(false)
      }
    }
  }, [canSelectDeals, selectedDeals, onSuccess, clearSelection])

  return {
    selectedDeals,
    toggleDealSelection,
    clearSelection,
    handleBulkAction,
    isBulkMoving,
    isBulkDeleting,
  }
}
