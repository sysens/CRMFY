'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import type { Deal, DealColumn } from '../types'
import type { DragStartEvent, DragOverEvent, DragEndEvent, DragCancelEvent } from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'

interface DealBoardOrderUpdate {
  id: string
  boardOrder: number
}

async function persistDealOrderUpdates(updates: DealBoardOrderUpdate[]) {
  const responses = await Promise.all(
    updates.map((update) =>
      fetchWithCsrf(`/api/deals/${update.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boardOrder: update.boardOrder }),
      })
    )
  )

  const failedResponse = responses.find((response) => !response.ok)
  if (failedResponse) {
    throw new Error(`Deal reorder failed with status ${failedResponse.status}`)
  }
}

interface UseDealDragDropReturn {
  activeDeal: Deal | null
  dragSourceColumnId: string | null
  handleDragStart: (event: DragStartEvent) => void
  handleDragOver: (event: DragOverEvent) => void
  handleDragEnd: (event: DragEndEvent) => Promise<void>
  handleDragCancel: (_event: DragCancelEvent) => void
}

export function useDealDragDrop(
  columns: DealColumn[],
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>,
  dealsById: Map<string, Deal>,
  fetchBoard: () => Promise<void>
): UseDealDragDropReturn {
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null)
  const [dragSourceColumnId, setDragSourceColumnId] = useState<string | null>(null)
  const columnsRef = useRef<DealColumn[]>(columns)
  const dragColumnsSnapshotRef = useRef<DealColumn[] | null>(null)

  useEffect(() => {
    columnsRef.current = columns
  }, [columns])

  const findColumnId = useCallback((id: string): string | undefined => {
    const currentColumns = columnsRef.current
    return (
      currentColumns.find((col) => col.deals.some((deal: Deal) => deal.id === id))?.id ||
      currentColumns.find((col) => col.id === id)?.id
    )
  }, [])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const deal = dealsById.get(String(event.active.id))
    if (deal) {
      setActiveDeal(deal)
      dragColumnsSnapshotRef.current = columnsRef.current.map((column) => ({
        ...column,
        deals: [...column.deals],
      }))
      const sourceColumnId = findColumnId(String(event.active.id))
      setDragSourceColumnId(sourceColumnId || null)
    }
  }, [dealsById, findColumnId])

  const restoreSnapshot = useCallback(() => {
    const snapshot = dragColumnsSnapshotRef.current
    if (!snapshot) return
    setColumns(
      snapshot.map((column) => ({
        ...column,
        deals: [...column.deals],
      }))
    )
  }, [setColumns])

  const cleanupDragState = useCallback(() => {
    setActiveDeal(null)
    setDragSourceColumnId(null)
    dragColumnsSnapshotRef.current = null
  }, [])

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return

    const activeId = String(active.id)
    const overId = String(over.id)

    const activeColumnId = findColumnId(activeId)
    const overColumnId = findColumnId(overId)

    if (!activeColumnId || !overColumnId || activeColumnId === overColumnId) return

        setColumns((prev) => {
      const activeItems = prev.find((col) => col.id === activeColumnId)?.deals || []
      const overItems = prev.find((col) => col.id === overColumnId)?.deals || []
      const activeIndex = activeItems.findIndex((i: Deal) => i.id === activeId)
      const overIndex = overItems.findIndex((i: Deal) => i.id === overId)

      let newIndex
      if (overItems.length === 0) {
        newIndex = 0
      } else {
        const isBelowOverItem =
          active.rect.current.translated && active.rect.current.translated.top > over.rect.top + over.rect.height
        const modifier = isBelowOverItem ? 1 : 0
        newIndex = overIndex >= 0 ? overIndex + modifier : overItems.length + 1
      }

      return prev.map((col) => {
        if (col.id === activeColumnId) {
          return {
            ...col,
            deals: col.deals.filter((item: Deal) => item.id !== activeId),
          }
        }
        if (col.id === overColumnId) {
          const moved = activeItems[activeIndex]
          if (!moved) return col

          // When deal is moved to another column, update its stage/status locally
          const updatedMoved: Deal = {
            ...moved,
            stageId: overColumnId,
            status: {
              label: col.title || col.name || "",
              color: col.color || "text-neutral-500 dark:text-neutral-400",
            },
          }

          const newDeals = [
            ...col.deals.slice(0, newIndex),
            updatedMoved,
            ...col.deals.slice(newIndex),
          ]

          return {
            ...col,
            deals: newDeals,
          }
        }
        return col
      })
    })
  }, [findColumnId, setColumns])

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null

    const overColumnId = overId ? findColumnId(overId) : null
    const sourceColumnId = dragSourceColumnId
    const restoreSnapshotWithReorder = () => {
      const snapshot = dragColumnsSnapshotRef.current
      if (!snapshot || !sourceColumnId) {
        restoreSnapshot()
        return
      }

      const snapshotSourceColumn = snapshot.find((column) => column.id === sourceColumnId)
      if (!snapshotSourceColumn) {
        restoreSnapshot()
        return
      }

      const activeIndex = snapshotSourceColumn.deals.findIndex((deal) => deal.id === activeId)
      const overIndex = overId
        ? snapshotSourceColumn.deals.findIndex((deal) => deal.id === overId)
        : -1

      if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
        restoreSnapshot()
        return
      }

      const reorderedDeals = arrayMove(snapshotSourceColumn.deals, activeIndex, overIndex)
      setColumns(
        snapshot.map((column) =>
          column.id === sourceColumnId
            ? {
                ...column,
                deals: [...reorderedDeals],
              }
            : {
                ...column,
                deals: [...column.deals],
              }
        )
      )
    }

    if (sourceColumnId && overColumnId && sourceColumnId !== overColumnId) {
      restoreSnapshot()
      try {
        const res = await fetchWithCsrf(`/api/deals/${activeId}/move-stage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stageId: overColumnId })
        })
        if (!res.ok) {
          Sentry.captureException(new Error('Failed to move stage on server'), {
            tags: { component: 'DealsBoard', action: 'move-stage' },
            extra: { dealId: activeId, stageId: overColumnId, status: res.status },
          })
          await fetchBoard()
        } else {
          await fetchBoard()
        }
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'DealsBoard', action: 'move-stage' },
          extra: { dealId: activeId, stageId: overColumnId },
        })
        await fetchBoard()
      }
    } else if (sourceColumnId && overColumnId && sourceColumnId === overColumnId) {
      restoreSnapshotWithReorder()
      const snapshot = dragColumnsSnapshotRef.current
      const sourceColumn = snapshot?.find((column) => column.id === sourceColumnId)
      if (!snapshot || !sourceColumn) {
        cleanupDragState()
        return
      }

      const activeIndex = sourceColumn.deals.findIndex((deal) => deal.id === activeId)
      const overIndex = overId
        ? sourceColumn.deals.findIndex((deal) => deal.id === overId)
        : -1

      if (activeIndex >= 0 && overIndex >= 0 && activeIndex !== overIndex) {
        const reorderedDeals = arrayMove(sourceColumn.deals, activeIndex, overIndex)
        try {
          await persistDealOrderUpdates(
            reorderedDeals.map((deal, index) => ({
              id: deal.id,
              boardOrder: index,
            }))
          )
          await fetchBoard()
        } catch (err) {
          Sentry.captureException(err, {
            tags: { component: 'DealsBoard', action: 'reorder-column' },
            extra: { sourceColumnId, dealId: activeId, overId },
          })
          await fetchBoard()
        }
      }
    } else if (sourceColumnId && !overColumnId) {
      restoreSnapshot()
    }

    cleanupDragState()
  }, [cleanupDragState, dragSourceColumnId, findColumnId, fetchBoard, restoreSnapshot, setColumns])

  const handleDragCancel = useCallback((_event: DragCancelEvent) => {
    restoreSnapshot()
    cleanupDragState()
  }, [cleanupDragState, restoreSnapshot])

  return {
    activeDeal,
    dragSourceColumnId,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
  }
}
