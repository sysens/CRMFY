'use client'

import { useMemo, useState } from 'react'
import type { Deal, DealColumn } from '../types'
import { mergeCurrencyTotals, sumDealValuesByCurrency } from '../utils/formatters'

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
  /** Valyuta bo'yicha jami qiymat (cents) */
  totalsByCurrency: Record<string, number>
}

function isClosedStage(column: DealColumn): boolean {
  return column.stageType === 'won' || column.stageType === 'lost'
}

/** Server hisoblagan son bo'lmasa, yuklangan kartalar soniga tayanamiz */
function getColumnDealCount(column: DealColumn): number {
  return typeof column.totalDeals === 'number' ? column.totalDeals : column.deals.length
}

export function useBoardFilters(options: UseBoardFiltersOptions): UseBoardFiltersReturn {
  const { columns, showClosedDeals } = options
  const [searchQuery, setSearchQuery] = useState('')

  const visibleColumns = useMemo(() => {
    if (showClosedDeals) return columns

    // Yopiq (won/lost) ustunlar ko'rinib turadi, lekin bo'sh holatda.
    return columns.map((column) =>
      isClosedStage(column)
        ? {
            ...column,
            deals: [],
            totalDeals: 0,
            totalsByCurrency: {},
            hasMore: false,
            nextCursor: null,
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

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const isSearchActive = normalizedQuery.length > 0

  const filteredColumns = useMemo(() => {
    if (!isSearchActive) return visibleColumns

    return visibleColumns.map((col) => {
      const deals = col.deals.filter(
        (d: Deal) =>
          d.title.toLowerCase().includes(normalizedQuery) ||
          d.dealId?.toLowerCase().includes(normalizedQuery)
      )
      // Lokal qidiruv faqat yuklangan kartalar bo'yicha ishlaydi — sonni ham shunga moslaymiz.
      return {
        ...col,
        deals,
        totalDeals: deals.length,
        totalsByCurrency: sumDealValuesByCurrency(deals),
      }
    })
  }, [visibleColumns, isSearchActive, normalizedQuery])

  const totalDealsCount = useMemo(
    () => filteredColumns.reduce((sum, col) => sum + getColumnDealCount(col), 0),
    [filteredColumns]
  )

  const overdueCount = useMemo(
    () =>
      filteredColumns.reduce(
        (sum, col) => sum + col.deals.filter((d: Deal) => (d.overdueTaskCount || 0) > 0).length,
        0
      ),
    [filteredColumns]
  )

  const totalsByCurrency = useMemo(() => {
    const totals: Record<string, number> = {}
    for (const col of filteredColumns) {
      if (col.totalsByCurrency) {
        mergeCurrencyTotals(totals, col.totalsByCurrency)
      } else {
        sumDealValuesByCurrency(col.deals, totals)
      }
    }
    return totals
  }, [filteredColumns])

  return {
    searchQuery,
    setSearchQuery,
    filteredColumns,
    dealsById,
    totalDealsCount,
    overdueCount,
    totalsByCurrency,
  }
}
