'use client'

import { useCallback, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { usePipelines, Pipeline } from './usePipelines'
import { useKanbanData } from './useKanbanData'
import { useBoardFilters } from './useBoardFilters'
import type { Deal, DealColumn } from '../types'

interface UseDealsKanbanOptions {
  onBoardUpdate?: () => void
}

interface UseDealsKanbanReturn {
  columns: DealColumn[]
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>
  pipelines: Pipeline[]
  activePipelineId: string | null
  setActivePipelineId: (id: string) => void
  isLoading: boolean
  showClosedDeals: boolean
  setShowClosedDeals: (show: boolean) => void
  fetchBoard: () => Promise<void>
  loadMoreColumn: (columnId: string) => Promise<void>
  loadingMoreColumnIds: ReadonlySet<string>
  dealsById: Map<string, Deal>
  filteredColumns: DealColumn[]
  searchQuery: string
  setSearchQuery: (q: string) => void
  totalDealsCount: number
  overdueCount: number
  /** Valyuta bo'yicha jami qiymat (cents) */
  totalsByCurrency: Record<string, number>
}

export function useDealsKanban(options: UseDealsKanbanOptions = {}): UseDealsKanbanReturn {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const urlShowClosed = searchParams?.get('showClosed') === 'true'
  const [showClosedDeals, setShowClosedDealsState] = useState(urlShowClosed)
  const [syncedUrlShowClosed, setSyncedUrlShowClosed] = useState(urlShowClosed)

  // URL -> state: URL dagi `showClosed` o'zgarsa (orqaga/oldinga, havola), holatni moslaymiz.
  if (syncedUrlShowClosed !== urlShowClosed) {
    setSyncedUrlShowClosed(urlShowClosed)
    setShowClosedDealsState(urlShowClosed)
  }

  // state -> URL: toggle o'zgarsa, boshqa query parametrlarini saqlagan holda URL ni yangilaymiz.
  const setShowClosedDeals = useCallback(
    (show: boolean) => {
      setShowClosedDealsState(show)
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      if (show) params.set('showClosed', 'true')
      else params.delete('showClosed')
      const query = params.toString()
      router.replace(`${pathname || '/deals'}${query ? `?${query}` : ''}`, { scroll: false })
    },
    [pathname, router, searchParams]
  )

  const {
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading: pipelinesLoading
  } = usePipelines()

  const {
    columns,
    setColumns,
    isLoading: boardLoading,
    fetchBoard,
    loadMoreColumn,
    loadingMoreColumnIds,
  } = useKanbanData({
    pipelineId: activePipelineId,
    showClosed: showClosedDeals,
    onBoardUpdate: options.onBoardUpdate,
  })

  const {
    searchQuery,
    setSearchQuery,
    filteredColumns,
    dealsById,
    totalDealsCount,
    overdueCount,
    totalsByCurrency,
  } = useBoardFilters({ columns, showClosedDeals })

  return {
    columns,
    setColumns,
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading: pipelinesLoading || boardLoading,
    showClosedDeals,
    setShowClosedDeals,
    fetchBoard,
    loadMoreColumn,
    loadingMoreColumnIds,
    dealsById,
    filteredColumns,
    searchQuery,
    setSearchQuery,
    totalDealsCount,
    overdueCount,
    totalsByCurrency,
  }
}

export type { Pipeline }
