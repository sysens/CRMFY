'use client'

import { useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { DashboardWidgetConfig, DEFAULT_CONFIG } from '../types'
import { ApiError, api } from '@/lib/client/api'

/** API dan kelgan layoutni DEFAULT_CONFIG bilan birlashtiradi — saqlangan ro'yxatda bo'lmagan vidjetlar yo'qolmasligi uchun */
function mergeWithDefault(apiLayout: DashboardWidgetConfig[]): DashboardWidgetConfig[] {
  if (!apiLayout || apiLayout.length === 0) return DEFAULT_CONFIG
  const byId = new Map(apiLayout.map((item) => [item.id, item]))
  return DEFAULT_CONFIG.map((defaultItem) => {
    const fromApi = byId.get(defaultItem.id)
    return fromApi
      ? { id: defaultItem.id, label: defaultItem.label, visible: fromApi.visible }
      : defaultItem
  })
}

export function useDashboardConfig() {
  const [config, setConfig] = useState<DashboardWidgetConfig[]>(DEFAULT_CONFIG)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const nextAllowedFetchAtRef = useRef<number>(0)

  const fetchConfig = useCallback(async () => {
    const now = Date.now()
    if (now < nextAllowedFetchAtRef.current) {
      return
    }

    if (inFlightRef.current) {
      await inFlightRef.current
      return
    }

    const fetchPromise = (async () => {
      try {
        const data = await api.request<{ layout?: DashboardWidgetConfig[] }>('/api/me/dashboard-config')
        if (data.layout && Array.isArray(data.layout) && data.layout.length > 0) {
          setConfig(mergeWithDefault(data.layout as DashboardWidgetConfig[]))
        } else {
          setConfig(DEFAULT_CONFIG)
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 429) {
          const retryAfterSeconds = error.retryAfter ?? 10
          nextAllowedFetchAtRef.current = Date.now() + retryAfterSeconds * 1000
          return
        }
        console.error('Failed to fetch dashboard config:', error)
        setConfig(DEFAULT_CONFIG)
      }
    })().finally(() => {
      inFlightRef.current = null
    })

    inFlightRef.current = fetchPromise
    await fetchPromise
  }, [])

  const persistConfig = useCallback(
    async (newConfig: DashboardWidgetConfig[], options?: { silent?: boolean }) => {
      try {
        await api.request<{ success: boolean }>('/api/me/dashboard-config', {
          method: 'POST',
          body: JSON.stringify({ layout: newConfig }),
        })
        setConfig(newConfig)
        if (!options?.silent) {
          toast.success('Dashboard ko\'rinishi saqlandi')
        }
      } catch (error) {
        if (!options?.silent) {
          toast.error('Dashboard ko\'rinishini saqlashda xatolik')
        }
      }
    },
    []
  )

  const saveConfig = useCallback(async (newConfig: DashboardWidgetConfig[]) => {
    await persistConfig(newConfig)
  }, [persistConfig])

  const saveConfigSilently = useCallback(async (newConfig: DashboardWidgetConfig[]) => {
    try {
      await persistConfig(newConfig, { silent: true })
    } catch {
      // silent mode
    }
  }, [persistConfig])

  return { config, setConfig, fetchConfig, saveConfig, saveConfigSilently }
}
