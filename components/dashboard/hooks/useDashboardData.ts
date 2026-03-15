'use client'

import { useMemo, useState } from 'react'
import useSWR, { type SWRConfiguration } from 'swr'
import type { DashboardStatsResponse } from '@/components/dashboard/types'

interface DashboardFilters {
  pipelineId: string
  branchId: string
  period: string
  startDate: string
  endDate: string
}

class DashboardFetchError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfter?: number
  ) {
    super(message)
    this.name = 'DashboardFetchError'
  }
}

function parseRetryAfterSeconds(value: string | null | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  if (Number.isFinite(parsed) && parsed > 0) return parsed
  return undefined
}

const fetchDashboardStats = async (url: string): Promise<DashboardStatsResponse> => {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) {
    const retryAfterFromHeader = parseRetryAfterSeconds(response.headers.get('retry-after'))
    const errorPayload = (await response.json().catch(() => ({}))) as {
      error?: string
      retryAfter?: number
    }
    const retryAfter =
      retryAfterFromHeader ??
      (typeof errorPayload.retryAfter === 'number' && errorPayload.retryAfter > 0
        ? errorPayload.retryAfter
        : undefined)
    const message = errorPayload.error || `Dashboard stats fetch failed: ${response.status}`
    throw new DashboardFetchError(message, response.status, retryAfter)
  }
  return response.json() as Promise<DashboardStatsResponse>
}

export function useDashboardData(filters: DashboardFilters) {
  const [lastSuccessfulStats, setLastSuccessfulStats] = useState<DashboardStatsResponse | null>(null)

  const validationError = useMemo(() => {
    if (filters.period !== 'custom') return null
    if (!filters.startDate || !filters.endDate) {
      return "Erkin davr uchun boshlanish va tugash sanalarini to'liq kiriting."
    }
    if (filters.startDate > filters.endDate) {
      return "Boshlanish sanasi tugash sanasidan oldin bo'lishi kerak."
    }
    return null
  }, [filters.endDate, filters.period, filters.startDate])

  const key = useMemo(() => {
    if (validationError) return null

    const params = new URLSearchParams()
    if (filters.pipelineId !== 'all') params.append('pipelineId', filters.pipelineId)
    if (filters.branchId !== 'all') params.append('branchId', filters.branchId)
    params.append('period', filters.period)

    if (filters.period === 'custom') {
      if (filters.startDate) params.append('startDate', filters.startDate)
      if (filters.endDate) params.append('endDate', filters.endDate)
    }

    params.append('tzOffsetMinutes', new Date().getTimezoneOffset().toString())
    return `/api/dashboard/stats?${params.toString()}`
  }, [filters.pipelineId, filters.branchId, filters.period, filters.startDate, filters.endDate, validationError])

  const onErrorRetry: NonNullable<
    SWRConfiguration<DashboardStatsResponse, DashboardFetchError>['onErrorRetry']
  > = (err, _key, _config, revalidate, opts) => {
    if (opts.retryCount >= 3) return
    if (err.status !== 429 && err.status < 500) return
    const waitMs = err.status === 429 ? Math.max((err.retryAfter ?? 10) * 1000, 1000) : 8000
    setTimeout(() => {
      void revalidate({ retryCount: opts.retryCount + 1 })
    }, waitMs)
  }

  const { data, error, isLoading, isValidating, mutate } = useSWR<
    DashboardStatsResponse,
    DashboardFetchError
  >(
    key,
    fetchDashboardStats,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 5000,
      keepPreviousData: true,
      shouldRetryOnError: (err) => {
        if (err.status === 429) return true
        return err.status >= 500
      },
      errorRetryInterval: 8000,
      errorRetryCount: 3,
      onErrorRetry,
      onSuccess: (nextData) => {
        setLastSuccessfulStats((previous) => (previous === nextData ? previous : nextData))
      },
    }
  )

  const stats = data ?? (validationError ? lastSuccessfulStats : null)
  const hasStaleData = Boolean(error && stats)

  return {
    stats,
    error: error ?? null,
    validationError,
    hasStaleData,
    isLoading: !stats && (isLoading || isValidating),
    refresh: () => mutate(),
  }
}
