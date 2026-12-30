'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import type { Deal, DealColumn } from '../types'
import type { DragStartEvent, DragOverEvent, DragEndEvent, DragCancelEvent } from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { getWorkflowColumnId } from '@/components/kanban/SortableWorkflowKanbanColumn'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { DEAL_ERROR_TEXT, ERROR_MOVE_DEAL, ERROR_REORDER_DEALS, MESSAGE_REORDER_WHILE_SEARCHING } from '../constants'

/** POST /api/deals/reorder bitta so'rovda qabul qiladigan maksimal ID soni */
const MAX_REORDER_IDS = 500

async function readErrorMessage(response: Response): Promise<string | null> {
  const payload = (await response.json().catch(() => null)) as { error?: unknown } | null
  return payload && typeof payload.error === 'string' && payload.error.trim() ? payload.error : null
}

/** Taxtadagi o'zgarishni saqlaydi. Rad etilsa server aytgan sabab ko'rsatiladi va `false` qaytadi. */
async function saveBoardChange(
  url: string,
  body: { stageId: string; orderedIds?: string[]; afterDealId?: string | null },
  action: 'move-stage' | 'reorder-column',
  fallbackMessage: string
): Promise<boolean> {
  const report = (error: unknown) =>
    Sentry.captureException(error, {
      tags: { component: 'DealsBoard', action },
      extra: { url, stageId: body.stageId },
    })

  try {
    const response = await fetchWithCsrf(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.ok) return true
    report(new Error(`Deal board change failed with status ${response.status}`))
    const reason = await readErrorMessage(response)
    toast.error(reason ? DEAL_ERROR_TEXT[reason] ?? reason : fallbackMessage)
  } catch (error) {
    report(error)
    toast.error(fallbackMessage)
  }
  return false
}

function adjustColumnCount(total: number | undefined, delta: number): number | undefined {
  return typeof total === 'number' ? Math.max(0, total + delta) : total
}

type SetColumns = React.Dispatch<React.SetStateAction<DealColumn[]>>

interface DragState {
  sourceColumnId: string
  snapshot: DealColumn[]
  /** Sudrash boshidagi setColumns: taxta shu orada yangilangan bo'lsa, eski snapshot yangi ma'lumotni bosmaydi */
  setColumns: SetColumns
}

interface UseDealDragDropReturn {
  activeDeal: Deal | null
  handleDragStart: (event: DragStartEvent) => void
  handleDragOver: (event: DragOverEvent) => void
  handleDragEnd: (event: DragEndEvent) => Promise<void>
  handleDragCancel: (_event: DragCancelEvent) => void
}

export function useDealDragDrop(
  columns: DealColumn[],
  setColumns: SetColumns,
  dealsById: Map<string, Deal>,
  fetchBoard: () => Promise<void>,
  isSearchActive = false
): UseDealDragDropReturn {
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null)
  const columnsRef = useRef<DealColumn[]>(columns)
  const dragRef = useRef<DragState | null>(null)

  useEffect(() => {
    columnsRef.current = columns
  }, [columns])

  const findColumnId = useCallback((id: string): string | undefined => {
    const currentColumns = columnsRef.current
    // Ustunning to'liq balandlikdagi o'rami `workflow-column:<id>` nishoni bilan ro'yxatdan o'tadi
    const columnId = getWorkflowColumnId(id) ?? id
    return (
      currentColumns.find((col) => col.deals.some((deal: Deal) => deal.id === id))?.id ||
      currentColumns.find((col) => col.id === columnId)?.id
    )
  }, [])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const activeId = String(event.active.id)
    const deal = dealsById.get(activeId)
    const sourceColumnId = findColumnId(activeId)
    if (deal && sourceColumnId) {
      setActiveDeal(deal)
      dragRef.current = { sourceColumnId, snapshot: columnsRef.current, setColumns }
    }
  }, [dealsById, findColumnId, setColumns])

  /** Joriy sudrash holatini qaytaradi va darhol bo'shatadi, shunda keyingi sudrash o'z holati bilan ishlaydi */
  const takeDragState = useCallback((): DragState | null => {
    const drag = dragRef.current
    dragRef.current = null
    setActiveDeal(null)
    return drag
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

      const moved = activeItems[activeIndex]
      if (!moved) return prev

      return prev.map((col) => {
        if (col.id === activeColumnId) {
          return {
            ...col,
            deals: col.deals.filter((item: Deal) => item.id !== activeId),
            totalDeals: adjustColumnCount(col.totalDeals, -1),
          }
        }
        if (col.id === overColumnId) {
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
            totalDeals: adjustColumnCount(col.totalDeals, 1),
          }
        }
        return col
      })
    })
  }, [findColumnId, setColumns])

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const drag = takeDragState()
    if (!drag) return

    const activeId = String(event.active.id)
    const overId = event.over ? String(event.over.id) : null
    const { sourceColumnId, snapshot } = drag
    const overColumnId = overId ? findColumnId(overId) : undefined

    if (!overId || !overColumnId) {
      drag.setColumns(snapshot)
      return
    }

    const isOverColumn = (getWorkflowColumnId(overId) ?? overId) === overColumnId

    if (sourceColumnId !== overColumnId) {
      // Karta bu paytda nishon ustunda turadi (handleDragOver): javob kelguncha o'sha yerda qoladi
      const targetDeals = columnsRef.current.find((column) => column.id === overColumnId)?.deals ?? []
      const fromIndex = targetDeals.findIndex((deal) => deal.id === activeId)
      const toIndex = isOverColumn
        ? targetDeals.length - 1
        : targetDeals.findIndex((deal) => deal.id === overId)
      const orderedDeals = fromIndex >= 0 ? arrayMove(targetDeals, fromIndex, toIndex) : null
      if (orderedDeals && fromIndex !== toIndex) {
        setColumns((prev) =>
          prev.map((column) => (column.id === overColumnId ? { ...column, deals: orderedDeals } : column))
        )
      }

      const saved = await saveBoardChange(
        `/api/deals/${activeId}/move-stage`,
        {
          stageId: overColumnId,
          ...(orderedDeals ? { afterDealId: orderedDeals[toIndex - 1]?.id ?? null } : {}),
        },
        'move-stage',
        ERROR_MOVE_DEAL
      )
      if (!saved) drag.setColumns(snapshot)
      await fetchBoard()
      return
    }

    const sourceDeals = snapshot.find((column) => column.id === sourceColumnId)?.deals ?? []
    const activeIndex = sourceDeals.findIndex((deal) => deal.id === activeId)
    const overIndex = isOverColumn
      ? sourceDeals.length - 1
      : sourceDeals.findIndex((deal) => deal.id === overId)

    if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
      drag.setColumns(snapshot)
      return
    }

    // Qidiruvda ustunning faqat bir qismi ko'rinadi, natija kutilganidek chiqmasligi mumkin
    if (isSearchActive) {
      drag.setColumns(snapshot)
      toast.info(MESSAGE_REORDER_WHILE_SEARCHING)
      return
    }

    const reorderedDeals = arrayMove(sourceDeals, activeIndex, overIndex)
    drag.setColumns(
      snapshot.map((column) =>
        column.id === sourceColumnId ? { ...column, deals: reorderedDeals } : column
      )
    )

    // Sudrash paytida taxta yangilangan bo'lsa, ustundan ketgan kartalar serverga yuborilmaydi
    const currentIds = new Set(
      columnsRef.current.find((column) => column.id === sourceColumnId)?.deals.map((deal) => deal.id)
    )
    await saveBoardChange(
      '/api/deals/reorder',
      {
        stageId: sourceColumnId,
        orderedIds: reorderedDeals
          .map((deal) => deal.id)
          .filter((id) => id === activeId || currentIds.has(id))
          .slice(0, MAX_REORDER_IDS),
      },
      'reorder-column',
      ERROR_REORDER_DEALS
    )
    await fetchBoard()
  }, [fetchBoard, findColumnId, isSearchActive, setColumns, takeDragState])

  const handleDragCancel = useCallback((_event: DragCancelEvent) => {
    const drag = takeDragState()
    drag?.setColumns(drag.snapshot)
  }, [takeDragState])

  return {
    activeDeal,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
  }
}
