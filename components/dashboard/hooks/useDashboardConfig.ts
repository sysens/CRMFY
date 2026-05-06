'use client'

import { useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { DashboardWidgetConfig, DEFAULT_CONFIG } from '../types'
import { ApiError, api } from '@/lib/client/api'

type StoredWidgetConfig = DashboardWidgetConfig | { i: string; visible?: boolean }

const SALES_ACTIVITY_ID = 'sales_activity'
const TARGET_WIDGET_ID = 'target_vs_actual'

function normalizeStoredWidgetConfig(item: StoredWidgetConfig): DashboardWidgetConfig | null {
  const id = "id" in item ? item.id : item.i
  if (!id) {
    return null
  }

  const defaultItem = DEFAULT_CONFIG.find((candidate) => candidate.id === id)
  if (!defaultItem) {
    return null
  }

  return {
    id: defaultItem.id,
    label: defaultItem.label,
    visible: "visible" in item ? item.visible !== false : true,
  }
}

function pinSalesActivityAfterTarget(config: DashboardWidgetConfig[]): DashboardWidgetConfig[] {
  const targetIndex = config.findIndex((item) => item.id === TARGET_WIDGET_ID)
  const salesActivityIndex = config.findIndex((item) => item.id === SALES_ACTIVITY_ID)

  if (targetIndex < 0 || salesActivityIndex < 0 || salesActivityIndex === targetIndex + 1) {
    return config
  }

  const nextConfig = [...config]
  const [salesActivity] = nextConfig.splice(salesActivityIndex, 1)
  const nextTargetIndex = nextConfig.findIndex((item) => item.id === TARGET_WIDGET_ID)
  nextConfig.splice(nextTargetIndex + 1, 0, salesActivity)

  return nextConfig
}

/** API dan kelgan layoutni DEFAULT_CONFIG bilan birlashtiradi — saqlangan ro'yxatda bo'lmagan vidjetlar yo'qolmasligi uchun */
function mergeWithDefault(apiLayout: StoredWidgetConfig[]): DashboardWidgetConfig[] {
  if (!apiLayout || apiLayout.length === 0) return pinSalesActivityAfterTarget(DEFAULT_CONFIG)

  const normalizedLayout = apiLayout
    .map(normalizeStoredWidgetConfig)
    .filter((item): item is DashboardWidgetConfig => item !== null)

  if (normalizedLayout.length === 0) return pinSalesActivityAfterTarget(DEFAULT_CONFIG)

  const byId = new Map(normalizedLayout.map((item) => [item.id, item]))
  const merged = normalizedLayout

  const missingDefaults = DEFAULT_CONFIG.filter((defaultItem) => !byId.has(defaultItem.id))
  return pinSalesActivityAfterTarget([...merged, ...missingDefaults])
}

export function useDashboardConfig() {
  const [config, setConfig] = useState<DashboardWidgetConfig[]>(DEFAULT_CONFIG)
  const [configError, setConfigError] = useState<string | null>(null)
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
        const data = await api.request<{ layout?: StoredWidgetConfig[] }>('/api/me/dashboard-config')
        setConfigError(null)
        if (data.layout && Array.isArray(data.layout) && data.layout.length > 0) {
          setConfig(mergeWithDefault(data.layout))
        } else {
          setConfig(DEFAULT_CONFIG)
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 429) {
          const retryAfterSeconds = error.retryAfter ?? 10
          nextAllowedFetchAtRef.current = Date.now() + retryAfterSeconds * 1000
          return
        }
        setConfigError("Dashboard tartibini yuklab bo'lmadi")
      }
    })().finally(() => {
      inFlightRef.current = null
    })

    inFlightRef.current = fetchPromise
    await fetchPromise
  }, [])

  const persistConfig = useCallback(
    async (
      newConfig: DashboardWidgetConfig[],
      options?: { silent?: boolean }
    ): Promise<boolean> => {
      try {
        await api.request<{ success: boolean }>('/api/me/dashboard-config', {
          method: 'POST',
          body: JSON.stringify({ layout: newConfig }),
        })
        setConfig(newConfig)
        setConfigError(null)
        if (!options?.silent) {
          toast.success('Dashboard ko\'rinishi saqlandi')
        }
        return true
      } catch {
        setConfigError("Dashboard tartibini saqlab bo'lmadi")
        if (!options?.silent) {
          toast.error('Dashboard ko\'rinishini saqlashda xatolik')
        }
        return false
      }
    },
    []
  )

  const saveConfig = useCallback(async (newConfig: DashboardWidgetConfig[]) => {
    return persistConfig(newConfig)
  }, [persistConfig])

  const saveConfigSilently = useCallback(async (newConfig: DashboardWidgetConfig[]) => {
    return persistConfig(newConfig, { silent: true })
  }, [persistConfig])

  return { config, setConfig, configError, fetchConfig, saveConfig, saveConfigSilently }
}
