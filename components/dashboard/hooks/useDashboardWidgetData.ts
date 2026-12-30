'use client'

import useSWR from 'swr'
import type { EmployeePresenceHeatmapStats, TaskCalendarStats } from '@/components/dashboard/types'

class DashboardWidgetFetchError extends Error {
  constructor(message: string, public status: number) {
    super(message)
    this.name = 'DashboardWidgetFetchError'
  }
}

async function widgetFetcher<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string }
    throw new DashboardWidgetFetchError(payload.error || `So'rov xatosi (${response.status})`, response.status)
  }
  return (await response.json()) as T
}

// Xatodan keyingi qayta urinish o'chirilmaydi: SWR xato holatida `refreshInterval`ni to'xtatib qo'yadi
const WIDGET_SWR_OPTIONS = {
  refreshInterval: 60_000,
  revalidateOnFocus: false,
  keepPreviousData: true,
  dedupingInterval: 10_000,
} as const

function withBranch(params: URLSearchParams, branchId?: string) {
  if (branchId && branchId !== 'all') params.set('branchId', branchId)
  return params
}

/** Vazifalar kalendari — faqat ko'rinayotgan oy yuklanadi */
export function useTaskCalendarMonth(year: number, monthIndex: number, branchId?: string) {
  const params = withBranch(new URLSearchParams({ year: String(year), month: String(monthIndex) }), branchId)
  return useSWR<TaskCalendarStats & { truncated?: boolean }, DashboardWidgetFetchError>(
    `/api/dashboard/task-calendar?${params.toString()}`,
    (url: string) => widgetFetcher<TaskCalendarStats & { truncated?: boolean }>(url),
    WIDGET_SWR_OPTIONS
  )
}

/** Xodimlar ish vaqti heatmap'i — dashboard statistikasidan alohida, kerak bo'lganda yuklanadi */
export function useEmployeePresenceHeatmap(branchId?: string) {
  const params = withBranch(new URLSearchParams(), branchId)
  const query = params.toString()
  return useSWR<EmployeePresenceHeatmapStats, DashboardWidgetFetchError>(
    `/api/dashboard/presence-heatmap${query ? `?${query}` : ''}`,
    (url: string) => widgetFetcher<EmployeePresenceHeatmapStats>(url),
    WIDGET_SWR_OPTIONS
  )
}
