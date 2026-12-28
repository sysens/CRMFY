'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import useSWR from 'swr'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
import type { Deal, DealColumn } from '../types'
import { ERROR_LOAD_MORE_DEALS } from '../constants'

interface KanbanColumnResponse {
  id: string
  name: string
  color: string
  order?: number
  stageType: string
  pipelineId?: string
  deals?: KanbanDeal[]
  /** Joriy filtrlar bo'yicha ustundagi bitimlar soni */
  totalDeals?: number
  /** Legacy: turli valyutalar aralash yig'indisi (cents) */
  totalValue?: number
  /** Valyuta bo'yicha yig'indi (cents) */
  totalsByCurrency?: Record<string, number>
  hasMore?: boolean
  nextCursor?: string | null
}

interface KanbanResponse {
  columns?: KanbanColumnResponse[]
  hasMore?: boolean
  nextCursor?: string | null
}

interface KanbanDealContact {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  avatarUrl?: string | null
}

interface KanbanDealOwner {
  id: string
  name: string | null
  email: string | null
  avatarUrl?: string | null
  memberships?: Array<{
    role: string
    customRole?: { name: string } | null
  }>
}

interface KanbanDeal {
  id: string
  title: string
  valueCents: number
  currency: string
  createdAt: string
  stageChangedAt?: string | null
  tags?: string[]
  contact?: KanbanDealContact | null
  owner?: KanbanDealOwner | null
  serviceType?: { id: string; key: string; name: string } | null
  university?: { id: string; name: string } | null
  faculty?: { id: string; name: string } | null
  program?: { id: string; name: string; degree?: string | null } | null
  totalTaskCount?: number
  completedTaskCount?: number
  overdueTaskCount?: number
  mentionCount?: number
  crmDocumentsCount?: number
  _count?: { crmDocuments: number }
}

interface UseKanbanDataOptions {
  pipelineId: string | null
  /** true bo'lsa yopiq (won/lost) bitimlar ham serverdan yuklanadi */
  showClosed: boolean
  onBoardUpdate?: () => void
}

interface UseKanbanDataReturn {
  columns: DealColumn[]
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>
  isLoading: boolean
  fetchBoard: () => Promise<void>
  /** Bitta ustun uchun keyingi sahifani yuklab, mavjud kartalarga qo'shadi */
  loadMoreColumn: (columnId: string) => Promise<void>
  loadingMoreColumnIds: ReadonlySet<string>
}

interface ColumnsOverride {
  key: string | null
  /** Override qaysi server javobi ustiga qurilganini bildiradi: yangi to'liq javob kelsa override bekor bo'ladi */
  data: KanbanResponse | undefined
  columns: DealColumn[]
}

type StageType = 'normal' | 'won' | 'lost'

function resolveOwnerRole(owner?: KanbanDealOwner | null): string {
  const membership = owner?.memberships?.[0]
  return membership?.customRole?.name || (membership?.role === 'admin' ? 'Admin' : 'Xodim')
}

function toCount(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function mapDeal(d: KanbanDeal, col: KanbanColumnResponse, pipelineId: string): Deal {
  return {
    completedTaskCount: toCount(d.completedTaskCount),
    totalTaskCount: toCount(d.totalTaskCount),
    overdueTaskCount: toCount(d.overdueTaskCount),
    crmDocumentsCount: toCount(d.crmDocumentsCount ?? d._count?.crmDocuments),
    mentionCount: toCount(d.mentionCount),
    id: d.id,
    dealId: d.title,
    title: d.title,
    value: d.valueCents,
    valueCents: d.valueCents,
    currency: d.currency,
    date: new Date(d.createdAt).toLocaleDateString('uz-UZ'),
    createdAt: d.createdAt,
    stageChangedAt: d.stageChangedAt ?? undefined,
    pipelineId,
    stageId: col.id,
    status: { label: col.name, color: col.color || 'hsl(var(--muted-foreground))' },
    tags: (d.tags || []).map((t: string) => ({ label: t, color: 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400' })),
    customFields: [],
    contact: d.contact ? { id: d.contact.id, name: d.contact.name, email: d.contact.email, phone: d.contact.phone, avatarUrl: d.contact.avatarUrl } : null,
    owner: d.owner ? { id: d.owner.id, name: d.owner.name, email: d.owner.email, avatarUrl: d.owner.avatarUrl, roleLabel: resolveOwnerRole(d.owner) } : null,
    serviceType: d.serviceType,
    university: d.university,
    faculty: d.faculty,
    program: d.program,
  }
}

function mapColumn(col: KanbanColumnResponse, pipelineId: string): DealColumn {
  return {
    id: col.id,
    title: col.name,
    color: col.color,
    stageType: (col.stageType === 'normal' || col.stageType === 'won' || col.stageType === 'lost' ? col.stageType : undefined) as StageType | undefined,
    borderClass: 'border-t-border',
    deals: (col.deals || []).map((d: KanbanDeal) => mapDeal(d, col, pipelineId)),
    totalDeals: typeof col.totalDeals === 'number' && Number.isFinite(col.totalDeals) ? col.totalDeals : undefined,
    totalsByCurrency: col.totalsByCurrency ?? undefined,
    hasMore: col.hasMore === true,
    nextCursor: col.nextCursor ?? null,
  }
}

function mapResponseToColumns(data: KanbanResponse, pipelineId: string): DealColumn[] {
  if (!data.columns || !Array.isArray(data.columns)) return []
  return data.columns.map((col) => mapColumn(col, pipelineId))
}

function appendColumnPage(columns: DealColumn[], columnId: string, page: DealColumn | null): DealColumn[] {
  return columns.map((col) => {
    if (col.id !== columnId) return col
    if (!page) {
      return { ...col, hasMore: false, nextCursor: null }
    }

    const existingIds = new Set(col.deals.map((deal) => deal.id))
    const appendedDeals = page.deals.filter((deal) => !existingIds.has(deal.id))

    return {
      ...col,
      deals: [...col.deals, ...appendedDeals],
      totalDeals: page.totalDeals ?? col.totalDeals,
      totalsByCurrency: page.totalsByCurrency ?? col.totalsByCurrency,
      hasMore: page.hasMore === true,
      nextCursor: page.nextCursor ?? null,
    }
  })
}

export function useKanbanData(options: UseKanbanDataOptions): UseKanbanDataReturn {
  const { pipelineId, showClosed, onBoardUpdate } = options
  const [columnsOverride, setColumnsOverride] = useState<ColumnsOverride | null>(null)
  const [loadingMoreColumnIds, setLoadingMoreColumnIds] = useState<ReadonlySet<string>>(() => new Set())
  const loadingMoreRef = useRef<Set<string>>(new Set())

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
    // showClosed=false bo'lsa server yopiq (won/lost) bitimlarni umuman yuklamaydi;
    // yopiq ustunlar esa bo'sh holatda ko'rinib turadi.
    params.append('showClosed', showClosed ? 'true' : 'false')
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

  const fetcher = useCallback((url: string) => api.request<KanbanResponse>(url), [])

  const { data, isLoading, mutate } = useSWR(key, fetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })

  const baseColumns = useMemo(
    () => (data && pipelineId ? mapResponseToColumns(data, pipelineId) : []),
    [data, pipelineId]
  )

  const columns = useMemo(() => {
    // Lokal o'zgarishlar (drag & drop, "Yana yuklash") faqat shu kalit va shu server javobi
    // uchun amal qiladi. Har qanday to'liq refetch yangi javob qaytarsa, ular tashlab yuboriladi.
    if (columnsOverride && columnsOverride.key === key && columnsOverride.data === data) {
      return columnsOverride.columns
    }

    return baseColumns
  }, [baseColumns, columnsOverride, data, key])

  const latestRef = useRef<{
    key: string | null
    data: KanbanResponse | undefined
    baseColumns: DealColumn[]
    columns: DealColumn[]
    pipelineId: string | null
  }>({ key, data, baseColumns, columns, pipelineId })

  useEffect(() => {
    latestRef.current = { key, data, baseColumns, columns, pipelineId }
  }, [baseColumns, columns, data, key, pipelineId])

  const setColumns = useCallback<React.Dispatch<React.SetStateAction<DealColumn[]>>>(
    (nextColumns) => {
      setColumnsOverride((current) => {
        const previousColumns =
          current && current.key === key && current.data === data ? current.columns : baseColumns
        const resolvedColumns =
          typeof nextColumns === 'function'
            ? nextColumns(previousColumns)
            : nextColumns

        return {
          key,
          data,
          columns: resolvedColumns,
        }
      })
    },
    [baseColumns, data, key]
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

  const setColumnLoadingMore = useCallback((columnId: string, loading: boolean) => {
    if (loading) loadingMoreRef.current.add(columnId)
    else loadingMoreRef.current.delete(columnId)

    setLoadingMoreColumnIds((current) => {
      if (current.has(columnId) === loading) return current
      const next = new Set(current)
      if (loading) next.add(columnId)
      else next.delete(columnId)
      return next
    })
  }, [])

  const loadMoreColumn = useCallback(async (columnId: string) => {
    const {
      key: requestKey,
      data: requestData,
      columns: currentColumns,
      pipelineId: requestPipelineId,
    } = latestRef.current
    if (!requestKey || !requestPipelineId || loadingMoreRef.current.has(columnId)) return

    const column = currentColumns.find((col) => col.id === columnId)
    const cursor = column?.nextCursor
    if (!column || !column.hasMore || !cursor) return

    const [path, query = ''] = requestKey.split('?')
    const params = new URLSearchParams(query)
    params.set('stageId', columnId)
    params.set('cursor', cursor)

    setColumnLoadingMore(columnId, true)
    try {
      const response = await api.request<KanbanResponse>(`${path}?${params.toString()}`)
      const responseColumn =
        response.columns?.find((col) => col.id === columnId) ?? response.columns?.[0] ?? null
      const page = responseColumn ? mapColumn({ ...responseColumn, id: columnId }, requestPipelineId) : null

      const {
        key: currentKey,
        data: currentData,
        baseColumns: currentBaseColumns,
      } = latestRef.current
      // Filtrlar o'zgargan yoki to'liq refetch bo'lgan bo'lsa, eski sahifani qo'shmaymiz.
      if (currentKey !== requestKey || currentData !== requestData) return

      setColumnsOverride((current) => {
        const previousColumns =
          current && current.key === currentKey && current.data === currentData
            ? current.columns
            : currentBaseColumns

        return {
          key: currentKey,
          data: currentData,
          columns: appendColumnPage(previousColumns, columnId, page),
        }
      })
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'useKanbanData', action: 'load-more-column' },
        extra: { pipelineId: requestPipelineId, columnId },
      })
      toast.error(ERROR_LOAD_MORE_DEALS)
    } finally {
      setColumnLoadingMore(columnId, false)
    }
  }, [setColumnLoadingMore])

  return {
    columns,
    setColumns,
    isLoading: !!key && isLoading,
    fetchBoard,
    loadMoreColumn,
    loadingMoreColumnIds,
  }
}
