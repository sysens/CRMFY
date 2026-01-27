'use client'

import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import type { Deal, DealColumn } from '../types'

interface UseBoardFiltersOptions {
  columns: DealColumn[]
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

export function useBoardFilters(options: UseBoardFiltersOptions): UseBoardFiltersReturn {
  const { columns } = options
  const [searchQuery, setSearchQuery] = useState('')

  const dealsById = useMemo(() => {
    const map = new Map<string, Deal>()
    for (const col of columns) {
      for (const d of col.deals) {
        map.set(d.id, d)
      }
    }
    return map
  }, [columns])

  const filteredColumns = useMemo(() => {
    if (!searchQuery) return columns
    
    const q = searchQuery.toLowerCase()
    return columns.map(col => ({
      ...col,
      deals: col.deals.filter((d: Deal) => 
        d.title.toLowerCase().includes(q) || 
        d.dealId?.toLowerCase().includes(q)
      )
    }))
  }, [columns, searchQuery])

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
