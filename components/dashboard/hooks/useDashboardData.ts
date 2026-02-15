'use client'

import { useCallback, useRef, useEffect, useState } from 'react'
import type { DashboardStatsResponse } from '@/components/dashboard/types'

interface DashboardFilters {
  pipelineId: string
  branchId: string
  period: string
  startDate: string
  endDate: string
}

export function useDashboardData(filters: DashboardFilters) {
  const [stats, setStats] = useState<DashboardStatsResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const requestIdRef = useRef(0)

  const fetchStats = useCallback(async () => {
    const isCustomPeriod = filters.period === 'custom'
    const hasValidCustomRange =
      Boolean(filters.startDate) &&
      Boolean(filters.endDate) &&
      filters.startDate <= filters.endDate

    if (isCustomPeriod && !hasValidCustomRange) {
      setIsLoading(false)
      return
    }

    const currentRequestId = ++requestIdRef.current
    setIsLoading(true)
    
    try {
      const params = new URLSearchParams()
      if (filters.pipelineId !== 'all') params.append('pipelineId', filters.pipelineId)
      if (filters.branchId !== 'all') params.append('branchId', filters.branchId)
      params.append('period', filters.period)
      
      if (filters.period === 'custom') {
        if (filters.startDate) params.append('startDate', filters.startDate)
        if (filters.endDate) params.append('endDate', filters.endDate)
      }
      params.append('tzOffsetMinutes', new Date().getTimezoneOffset().toString())

      const response = await fetch(`/api/dashboard/stats?${params.toString()}`, { cache: 'no-store' })
      if (!response.ok) {
        throw new Error(`Dashboard stats fetch failed: ${response.status}`)
      }
      if (currentRequestId === requestIdRef.current) {
        const data = await response.json()
        setStats(data)
      }
    } catch (error) {
      console.error('Failed to fetch dashboard stats:', error)
    } finally {
      if (currentRequestId === requestIdRef.current) {
        setIsLoading(false)
      }
    }
  }, [filters.pipelineId, filters.branchId, filters.period, filters.startDate, filters.endDate])

  useEffect(() => {
    fetchStats()
  }, [fetchStats])

  return { stats, isLoading, refresh: fetchStats }
}
