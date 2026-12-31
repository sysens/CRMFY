'use client'

import { useMemo } from 'react'
import type { Deal, DealColumn } from '../types'
import { mergeCurrencyTotals, sumDealValuesByCurrency } from '../utils/formatters'

interface UseBoardFiltersOptions {
  columns: DealColumn[]
  showClosedDeals: boolean
}

interface UseBoardFiltersReturn {
  filteredColumns: DealColumn[]
  dealsById: Map<string, Deal>
  /** Jarayondagi bitimlar soni: yutilgan/yo'qotilgan bosqichlar hisobga olinmaydi */
  totalDealsCount: number
  /** Jarayondagi bitimlardan muddati o'tgan vazifasi borlari */
  overdueCount: number
  /** Jarayondagi bitimlarning valyuta bo'yicha jami qiymati (cents) */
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

  const filteredColumns = useMemo(() => {
    if (showClosedDeals) return columns

    // Yopiq (won/lost) ustunlarda faqat sanoq qoladi, kartalari ko'rsatilmaydi.
    return columns.map((column) =>
      isClosedStage(column)
        ? {
            ...column,
            deals: [],
            overdueDeals: 0,
            hasMore: false,
            nextCursor: null,
            closedHidden: true,
          }
        : column
    )
  }, [columns, showClosedDeals])

  const dealsById = useMemo(() => {
    const map = new Map<string, Deal>()
    for (const col of filteredColumns) {
      for (const d of col.deals) {
        map.set(d.id, d)
      }
    }
    return map
  }, [filteredColumns])

  // Yopiq ustunlar ko'rsatilganda ham sarlavhadagi "Jarayonda" va "Qiymat" o'zgarmaydi
  const openColumns = useMemo(() => columns.filter((column) => !isClosedStage(column)), [columns])

  const totalDealsCount = useMemo(
    () => openColumns.reduce((sum, col) => sum + getColumnDealCount(col), 0),
    [openColumns]
  )

  const overdueCount = useMemo(
    () =>
      openColumns.reduce(
        (sum, col) =>
          sum + (col.overdueDeals ?? col.deals.filter((d: Deal) => (d.overdueTaskCount || 0) > 0).length),
        0
      ),
    [openColumns]
  )

  const totalsByCurrency = useMemo(() => {
    const totals: Record<string, number> = {}
    for (const col of openColumns) {
      if (col.totalsByCurrency) {
        mergeCurrencyTotals(totals, col.totalsByCurrency)
      } else {
        sumDealValuesByCurrency(col.deals, totals)
      }
    }
    return totals
  }, [openColumns])

  return {
    filteredColumns,
    dealsById,
    totalDealsCount,
    overdueCount,
    totalsByCurrency,
  }
}
