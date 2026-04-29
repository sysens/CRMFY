'use client'

import { useMemo, useState } from 'react'
import type { Deal, DealColumn } from '../types'

interface UseBoardFiltersOptions {
  columns: DealColumn[]
  showClosedDeals: boolean
}

interface UseBoardFiltersReturn {
  searchQuery: string
  setSearchQuery: (q: string) => void
  filteredColumns: DealColumn[]
  dealsById: Map<string, Deal>
  totalDealsCount: number
  overdueCount: number
  totalValue: number
}

const calcColumnTotal = (col: DealColumn): number => 
  col.deals.reduce((sum, d) => sum + (d.value || 0), 0)

function isClosedStage(column: DealColumn): boolean {
  return column.stageType === 'won' || column.stageType === 'lost'
}

export function useBoardFilters(options: UseBoardFiltersOptions): UseBoardFiltersReturn {
  const { columns, showClosedDeals } = options
  const [searchQuery, setSearchQuery] = useState('')

  const visibleColumns = useMemo(() => {
    if (showClosedDeals) return columns

    return columns.map((column) =>
      isClosedStage(column)
        ? {
            ...column,
            deals: [],
          }
        : column
    )
  }, [columns, showClosedDeals])

  const dealsById = useMemo(() => {
    const map = new Map<string, Deal>()
    for (const col of visibleColumns) {
      for (const d of col.deals) {
        map.set(d.id, d)
      }
    }
    return map
  }, [visibleColumns])

  const filteredColumns = useMemo(() => {
    if (!searchQuery) return visibleColumns
    
    const q = searchQuery.toLowerCase()
    return visibleColumns.map(col => ({
      ...col,
      deals: col.deals.filter((d: Deal) => 
        d.title.toLowerCase().includes(q) || 
        d.dealId?.toLowerCase().includes(q)
      )
    }))
  }, [visibleColumns, searchQuery])

  const totalDealsCount = useMemo(() => 
    filteredColumns.reduce((sum, col) => sum + col.deals.length, 0), 
    [filteredColumns]
  )
  
  const overdueCount = useMemo(() => 
    filteredColumns.reduce((sum, col) => 
      sum + col.deals.filter((d: Deal) => (d.overdueTaskCount || 0) > 0).length, 0
    ), 
    [filteredColumns]
  )
  
  const totalValue = useMemo(() => 
    filteredColumns.reduce((sum, col) => sum + calcColumnTotal(col), 0), 
    [filteredColumns]
  )

  return {
    searchQuery,
    setSearchQuery,
    filteredColumns,
    dealsById,
    totalDealsCount,
    overdueCount,
    totalValue,
  }
}
