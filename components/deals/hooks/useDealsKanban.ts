'use client'

import { useCallback, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { usePipelines, Pipeline } from './usePipelines'
import { useKanbanData } from './useKanbanData'
import { useBoardFilters } from './useBoardFilters'
import { useDebounce } from '@/lib/client/hooks'
import type { Deal, DealColumn } from '../types'
import { ERROR_FETCH_BOARD, ERROR_FETCH_PIPELINES } from '../constants'
import { getUrlFilterLabels, URL_FILTER_KEYS } from '../utils/url-filters'

const SEARCH_DEBOUNCE_MS = 400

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
  /** Voronkalar yoki taxta yuklanmadi va ko'rsatadigan narsa yo'q */
  loadError: string | null
  retryLoad: () => void
  /** Havoladan kelgan filtrlar (masalan, dashboard kartasidan) */
  urlFilterLabels: string[]
  clearUrlFilters: () => void
  /** Qidiruv yoki havola filtri sababli bitimlarning bir qismigina ko'rinyapti */
  isFiltered: boolean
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
  const [searchQuery, setSearchQuery] = useState('')
  const search = useDebounce(searchQuery.trim(), SEARCH_DEBOUNCE_MS)
  const [syncedUrlShowClosed, setSyncedUrlShowClosed] = useState(urlShowClosed)

  // URL -> state: URL dagi `showClosed` o'zgarsa (orqaga/oldinga, havola), holatni moslaymiz.
  if (syncedUrlShowClosed !== urlShowClosed) {
    setSyncedUrlShowClosed(urlShowClosed)
    setShowClosedDealsState(urlShowClosed)
  }

  const replaceQuery = useCallback(
    (params: URLSearchParams) => {
      const query = params.toString()
      router.replace(`${pathname || '/deals'}${query ? `?${query}` : ''}`, { scroll: false })
    },
    [pathname, router]
  )

  // state -> URL: toggle o'zgarsa, boshqa query parametrlarini saqlagan holda URL ni yangilaymiz.
  const setShowClosedDeals = useCallback(
    (show: boolean) => {
      setShowClosedDealsState(show)
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      if (show) params.set('showClosed', 'true')
      else params.delete('showClosed')
      replaceQuery(params)
    },
    [replaceQuery, searchParams]
  )

  const clearUrlFilters = useCallback(() => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    URL_FILTER_KEYS.forEach((key) => params.delete(key))
    replaceQuery(params)
  }, [replaceQuery, searchParams])

  const {
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading: pipelinesLoading,
    hasError: pipelinesFailed,
    refetch: refetchPipelines,
  } = usePipelines()

  const {
    columns,
    setColumns,
    isLoading: boardLoading,
    hasError: boardFailed,
    fetchBoard,
    loadMoreColumn,
    loadingMoreColumnIds,
  } = useKanbanData({
    pipelineId: activePipelineId,
    showClosed: showClosedDeals,
    search,
    onBoardUpdate: options.onBoardUpdate,
  })

  const {
    filteredColumns,
    dealsById,
    totalDealsCount,
    overdueCount,
    totalsByCurrency,
  } = useBoardFilters({ columns, showClosedDeals })

  const pipelinesMissing = pipelinesFailed && pipelines.length === 0
  const loadError = pipelinesMissing
    ? ERROR_FETCH_PIPELINES
    : boardFailed && columns.length === 0
      ? ERROR_FETCH_BOARD
      : null
  const urlFilterLabels = getUrlFilterLabels(searchParams, columns)

  return {
    columns,
    setColumns,
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading: pipelinesLoading || boardLoading,
    loadError,
    retryLoad: () => void (pipelinesMissing ? refetchPipelines() : fetchBoard()),
    urlFilterLabels,
    clearUrlFilters,
    isFiltered: urlFilterLabels.length > 0 || search.length > 0,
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
