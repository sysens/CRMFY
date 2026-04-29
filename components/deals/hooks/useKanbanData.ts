'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import useSWR from 'swr'
import { useSearchParams } from 'next/navigation'
import { api } from '@/lib/client/api'
import type { DealColumn } from '../types'

interface KanbanColumn {
  id: string
  name: string
  color: string
  stageType: string
  deals: KanbanDeal[]
}

interface KanbanDealContact {
  id: string
  name: string | null
  email: string | null
  phone: string | null
}

interface KanbanDealOwner {
  id: string
  name: string | null
  email: string | null
}

interface KanbanDeal {
  id: string
  title: string
  valueCents: number
  currency: string
  createdAt: string
  tags?: string[]
  contact?: KanbanDealContact | null
  owner?: KanbanDealOwner | null
  _count?: { tasks: number }
}

interface UseKanbanDataOptions {
  pipelineId: string | null
  onBoardUpdate?: () => void
}

interface UseKanbanDataReturn {
  columns: DealColumn[]
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>
  isLoading: boolean
  fetchBoard: () => Promise<void>
}

type StageType = 'normal' | 'won' | 'lost'

function mapResponseToColumns(data: { columns?: KanbanColumn[] }, pipelineId: string): DealColumn[] {
  if (!data.columns || !Array.isArray(data.columns)) return []
  return data.columns.map((col: KanbanColumn) => ({
    id: col.id,
    title: col.name,
    color: col.color,
    stageType: (col.stageType === 'normal' || col.stageType === 'won' || col.stageType === 'lost' ? col.stageType : undefined) as StageType | undefined,
    borderClass: 'border-t-border',
    deals: (col.deals || []).map((d: KanbanDeal) => ({
      id: d.id,
      dealId: d.title,
      title: d.title,
      value: d.valueCents,
      valueCents: d.valueCents,
      currency: d.currency,
      date: new Date(d.createdAt).toLocaleDateString('uz-UZ'),
      createdAt: d.createdAt,
      pipelineId,
      stageId: col.id,
      status: { label: col.name, color: col.color || 'hsl(var(--muted-foreground))' },
      tags: (d.tags || []).map((t: string) => ({ label: t, color: 'bg-muted text-muted-foreground' })),
      overdueTaskCount: d._count?.tasks || 0,
      customFields: [],
      contact: d.contact ? { id: d.contact.id, name: d.contact.name, email: d.contact.email, phone: d.contact.phone } : null,
      owner: d.owner ? { id: d.owner.id, name: d.owner.name, email: d.owner.email } : null,
    })),
  }))
}

export function useKanbanData(options: UseKanbanDataOptions): UseKanbanDataReturn {
  const { pipelineId, onBoardUpdate } = options
  const [columnsOverride, setColumnsOverride] = useState<{
    key: string | null
    columns: DealColumn[]
  } | null>(null)

  const searchParams = useSearchParams()
  const urlBranchId = searchParams?.get('branchId')
  const urlOwnerId = searchParams?.get('ownerId')
  const urlLeadSourceId = searchParams?.get('leadSourceId')
  const urlStageId = searchParams?.get('stageId')
  const urlStatus = searchParams?.get('status')
  const urlDateField = searchParams?.get('dateField')
  const urlPeriod = searchParams?.get('period')
  const urlTzOffsetMinutes = searchParams?.get('tzOffsetMinutes')
  const urlStartDate = searchParams?.get('startDate')
  const urlEndDate = searchParams?.get('endDate')

  const key = (() => {
    if (!pipelineId) return null
    const params = new URLSearchParams()
    params.append('pipelineId', pipelineId)
    // Board columns must always stay visible. Closed cards are hidden locally,
    // otherwise won/lost stage columns disappear together with their deals.
    params.append('showClosed', 'true')
    if (urlBranchId) params.append('branchId', urlBranchId)
    if (urlOwnerId) params.append('ownerId', urlOwnerId)
    if (urlLeadSourceId) params.append('leadSourceId', urlLeadSourceId)
    if (urlStageId) params.append('stageId', urlStageId)
    if (urlStatus) params.append('status', urlStatus)
    if (urlDateField) params.append('dateField', urlDateField)
    if (urlPeriod) params.append('period', urlPeriod)
    if (urlTzOffsetMinutes) params.append('tzOffsetMinutes', urlTzOffsetMinutes)
    if (urlStartDate) params.append('startDate', urlStartDate)
    if (urlEndDate) params.append('endDate', urlEndDate)
    return `/api/deals/kanban?${params.toString()}`
  })()

  const fetcher = useCallback((url: string) => api.request<{ columns?: KanbanColumn[] }>(url), [])

  const { data, isLoading, mutate } = useSWR(key, fetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })

  const baseColumns = useMemo(
    () => (data && pipelineId ? mapResponseToColumns(data, pipelineId) : []),
    [data, pipelineId]
  )

  const columns = useMemo(() => {
    if (columnsOverride?.key === key) {
      return columnsOverride.columns
    }

    return baseColumns
  }, [baseColumns, columnsOverride, key])

  const setColumns = useCallback<React.Dispatch<React.SetStateAction<DealColumn[]>>>(
    (nextColumns) => {
      setColumnsOverride((current) => {
        const previousColumns =
          current?.key === key ? current.columns : baseColumns
        const resolvedColumns =
          typeof nextColumns === 'function'
            ? nextColumns(previousColumns)
            : nextColumns

        return {
          key,
          columns: resolvedColumns,
        }
      })
    },
    [baseColumns, key]
  )

  useEffect(() => {
    if (data && pipelineId) {
      onBoardUpdate?.()
    }
  }, [data, onBoardUpdate, pipelineId])

  const fetchBoard = useCallback(async () => {
    if (key) {
      try {
        setColumnsOverride(null)
        await mutate()
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'useKanbanData', action: 'mutate' },
          extra: { pipelineId },
        })
      }
    }
  }, [key, mutate, pipelineId])

  return {
    columns,
      setColumns,
    isLoading: !!key && isLoading,
    fetchBoard,
  }
}
