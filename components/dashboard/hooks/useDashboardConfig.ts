'use client'

import { useState, useCallback, useRef } from 'react'
import { sileo } from 'sileo'
import { DashboardWidgetConfig, DEFAULT_CONFIG } from '../types'
import { ApiError, api } from '@/lib/client/api'

type StoredWidgetConfig = DashboardWidgetConfig | { i: string; visible?: boolean }

const SALES_ACTIVITY_ID = 'sales_activity'
const TARGET_WIDGET_ID = 'target_vs_actual'
const CONVERSION_WIDGET_ID = 'conversion_funnel'
const PRESENCE_HEATMAP_WIDGET_ID = 'employee_presence_heatmap'
const TASK_CALENDAR_WIDGET_ID = 'task_calendar'
const TOP_DEALS_WIDGET_ID = 'top_deals'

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

function pinWidgetAfter(
  config: DashboardWidgetConfig[],
  widgetId: string,
  anchorId: string
): DashboardWidgetConfig[] {
  const anchorIndex = config.findIndex((item) => item.id === anchorId)
  const widgetIndex = config.findIndex((item) => item.id === widgetId)

  if (anchorIndex < 0 || widgetIndex < 0 || widgetIndex === anchorIndex + 1) {
    return config
  }

  const nextConfig = [...config]
  const [widget] = nextConfig.splice(widgetIndex, 1)
  if (!widget) {
    return config
  }
  const nextAnchorIndex = nextConfig.findIndex((item) => item.id === anchorId)
  nextConfig.splice(nextAnchorIndex + 1, 0, widget)

  return nextConfig
}

function pinDashboardPairs(config: DashboardWidgetConfig[]): DashboardWidgetConfig[] {
  return pinWidgetAfter(
    pinWidgetAfter(config, SALES_ACTIVITY_ID, TARGET_WIDGET_ID),
    PRESENCE_HEATMAP_WIDGET_ID,
    CONVERSION_WIDGET_ID
  )
}

function pinDashboardAdjacentWidgets(config: DashboardWidgetConfig[]): DashboardWidgetConfig[] {
  return pinWidgetAfter(
    pinDashboardPairs(config),
    TOP_DEALS_WIDGET_ID,
    TASK_CALENDAR_WIDGET_ID
  )
}

/** API dan kelgan layoutni DEFAULT_CONFIG bilan birlashtiradi — saqlangan ro'yxatda bo'lmagan vidjetlar yo'qolmasligi uchun */
function mergeWithDefault(apiLayout: StoredWidgetConfig[]): DashboardWidgetConfig[] {
  if (!apiLayout || apiLayout.length === 0) return pinDashboardAdjacentWidgets(DEFAULT_CONFIG)

  const normalizedLayout = apiLayout
    .map(normalizeStoredWidgetConfig)
    .filter((item): item is DashboardWidgetConfig => item !== null)

  if (normalizedLayout.length === 0) return pinDashboardAdjacentWidgets(DEFAULT_CONFIG)

  // Takroriy id'lar bo'lsa birinchisi qoladi
  const seen = new Set<string>()
  const merged = normalizedLayout.filter((item) => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })

  // Foydalanuvchi saqlagan tartib saqlanadi — juftlab joylashtirish (pin) faqat
  // standart tartibga qo'llaniladi; yangi vidjetlar oxiriga qo'shiladi.
  const missingDefaults = DEFAULT_CONFIG.filter((defaultItem) => !seen.has(defaultItem.id))
  return [...merged, ...missingDefaults]
}

export function useDashboardConfig() {
  const [config, setConfig] = useState<DashboardWidgetConfig[]>(pinDashboardAdjacentWidgets(DEFAULT_CONFIG))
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
          setConfig(pinDashboardAdjacentWidgets(DEFAULT_CONFIG))
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 429) {
          const retryAfterSeconds = error.retryAfter ?? 10
          nextAllowedFetchAtRef.current = Date.now() + retryAfterSeconds * 1000
          return
        }
        setConfigError("Ish stoli tartibini yuklab bo'lmadi")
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
        setConfigError(null)
        if (!options?.silent) {
          // Jim saqlashda tartib ekranda allaqachon qo'llangan: kechikkan javob yangiroq tartibni bosib ketmasin
          setConfig(newConfig)
          sileo.success({
            title: 'Ish stoli ko\'rinishi saqlandi',
            position: 'top-center',
          })
        }
        return true
      } catch {
        setConfigError("Ish stoli tartibini saqlab bo'lmadi")
        if (!options?.silent) {
          sileo.error({
            title: 'Ish stoli ko\'rinishini saqlashda xatolik',
            position: 'top-center',
          })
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
