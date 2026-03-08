'use client'

import { useState, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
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
  dealsById: Map<string, Deal>
  filteredColumns: DealColumn[]
  searchQuery: string
  setSearchQuery: (q: string) => void
  totalDealsCount: number
  overdueCount: number
  totalValue: number
}

export function useDealsKanban(options: UseDealsKanbanOptions = {}): UseDealsKanbanReturn {
  const [showClosedDeals, setShowClosedDeals] = useState(false)
  
  const searchParams = useSearchParams()
  const urlShowClosed = searchParams?.get('showClosed') === 'true'

  useEffect(() => {
    if (urlShowClosed) {
      setShowClosedDeals(true)
    }
  }, [urlShowClosed])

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
  } = useKanbanData({
    pipelineId: activePipelineId,
    showClosedDeals,
    onBoardUpdate: options.onBoardUpdate,
  })

  const {
    searchQuery,
    setSearchQuery,
    filteredColumns,
    dealsById,
    totalDealsCount,
    overdueCount,
    totalValue,
  } = useBoardFilters({ columns })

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
    dealsById,
    filteredColumns,
    searchQuery,
    setSearchQuery,
    totalDealsCount,
    overdueCount,
    totalValue,
  }
}

export type { Pipeline }
