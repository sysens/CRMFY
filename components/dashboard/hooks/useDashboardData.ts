'use client'

import { useEffect, useMemo } from 'react'
import useSWR from 'swr'
import type { DashboardStatsResponse } from '@/components/dashboard/types'

interface DashboardFilters {
  pipelineId: string
  branchId: string
  period: string
  startDate: string
  endDate: string
}

const fetchDashboardStats = async (url: string): Promise<DashboardStatsResponse> => {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) {
    throw new Error(`Dashboard stats fetch failed: ${response.status}`)
  }
  return response.json() as Promise<DashboardStatsResponse>
}

export function useDashboardData(filters: DashboardFilters) {
  const key = useMemo(() => {
    const isCustomPeriod = filters.period === 'custom'
    const hasValidCustomRange =
      Boolean(filters.startDate) &&
      Boolean(filters.endDate) &&
      filters.startDate <= filters.endDate

    if (isCustomPeriod && !hasValidCustomRange) {
      return null
    }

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
  }, [filters.pipelineId, filters.branchId, filters.period, filters.startDate, filters.endDate])

  const { data, error, isLoading, isValidating, mutate } = useSWR<DashboardStatsResponse>(
    key,
    fetchDashboardStats,
    {
      revalidateOnFocus: false,
      dedupingInterval: 5000,
      keepPreviousData: true,
    }
  )

  useEffect(() => {
    if (error) {
      console.error('Failed to fetch dashboard stats:', error)
    }
  }, [error])

  return {
    stats: data ?? null,
    isLoading: isLoading || isValidating,
    refresh: () => mutate(),
  }
}
