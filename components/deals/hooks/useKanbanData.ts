'use client'

import { useState, useCallback, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useSearchParams } from 'next/navigation'
import type { DealColumn } from '../types'

interface KanbanColumn {
  id: string
  name: string
  color: string
  stageType: string
  deals: KanbanDeal[]
}

interface KanbanDeal {
  id: string
  title: string
  valueCents: number
  currency: string
  createdAt: string
  tags?: string[]
  _count?: { tasks: number }
}

interface UseKanbanDataOptions {
  pipelineId: string | null
  showClosedDeals: boolean
  onBoardUpdate?: () => void
}

interface UseKanbanDataReturn {
  columns: DealColumn[]
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>
  isLoading: boolean
  fetchBoard: () => Promise<void>
}

export function useKanbanData(options: UseKanbanDataOptions): UseKanbanDataReturn {
  const { pipelineId, showClosedDeals, onBoardUpdate } = options
  const [columns, setColumns] = useState<DealColumn[]>([])
  const [isLoading, setIsLoading] = useState(true)

  const searchParams = useSearchParams()
  const urlBranchId = searchParams.get('branchId')
  const urlOwnerId = searchParams.get('ownerId')
  const urlLeadSourceId = searchParams.get('leadSourceId')
  const urlStageId = searchParams.get('stageId')
  const urlStartDate = searchParams.get('startDate')
  const urlEndDate = searchParams.get('endDate')

  const fetchBoard = useCallback(async () => {
    if (!pipelineId) return
    
    setIsLoading(true)
    try {
      const params = new URLSearchParams()
      params.append('pipelineId', pipelineId)
      params.append('showClosed', showClosedDeals.toString())
      
      if (urlBranchId) params.append('branchId', urlBranchId)
      if (urlOwnerId) params.append('ownerId', urlOwnerId)
      if (urlLeadSourceId) params.append('leadSourceId', urlLeadSourceId)
      if (urlStageId) params.append('stageId', urlStageId)
      if (urlStartDate) params.append('startDate', urlStartDate)
      if (urlEndDate) params.append('endDate', urlEndDate)

      const res = await fetch(`/api/deals/kanban?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch board data')
      
      const contentType = res.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        throw new Error('Non-JSON response')
      }
      
      const data = await res.json()
      
      if (data.columns) {
        const mappedColumns: DealColumn[] = data.columns.map((col: KanbanColumn) => ({
          id: col.id,
          title: col.name,
          color: col.color,
          stageType: col.stageType,
          borderClass: 'border-t-border',
          deals: (col.deals || []).map((d: KanbanDeal) => ({
            id: d.id,
            dealId: d.title,
            title: d.title,
            value: d.valueCents,
            valueCents: d.valueCents,
            currency: d.currency,
            date: new Date(d.createdAt).toLocaleDateString(),
            createdAt: d.createdAt,
            pipelineId: pipelineId,
            stageId: col.id,
            status: { label: col.name, color: col.color || 'hsl(var(--muted-foreground))' },
            tags: (d.tags || []).map((t: string) => ({ label: t, color: 'bg-muted text-muted-foreground' })),
            overdueTaskCount: d._count?.tasks || 0,
            customFields: []
          }))
        }))
        setColumns(mappedColumns)
      }
      
      onBoardUpdate?.()
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'useKanbanData', action: 'fetch-board' },
        extra: { pipelineId, showClosed: showClosedDeals },
      })
    } finally {
      setIsLoading(false)
    }
  }, [pipelineId, showClosedDeals, urlBranchId, urlOwnerId, urlLeadSourceId, urlStageId, urlStartDate, urlEndDate, onBoardUpdate])

  useEffect(() => {
    if (pipelineId) {
      fetchBoard()
    }
  }, [pipelineId, showClosedDeals, urlBranchId, urlOwnerId, urlLeadSourceId, urlStageId, urlStartDate, urlEndDate])

  return {
    columns,
    setColumns,
    isLoading,
    fetchBoard,
  }
}
