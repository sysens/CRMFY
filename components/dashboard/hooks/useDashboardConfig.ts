'use client'

import { useState, useCallback } from 'react'
import { toast } from 'sonner'
import { DashboardWidgetConfig, DEFAULT_CONFIG } from '../types'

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

  const fetchConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/me/dashboard-config')
      if (res.ok) {
        const data = await res.json()
        if (data.layout && Array.isArray(data.layout) && data.layout.length > 0) {
          setConfig(mergeWithDefault(data.layout as DashboardWidgetConfig[]))
        } else {
          setConfig(DEFAULT_CONFIG)
        }
      }
    } catch (error) {
      console.error('Failed to fetch dashboard config:', error)
      setConfig(DEFAULT_CONFIG)
    }
  }, [])

  const saveConfig = useCallback(async (newConfig: DashboardWidgetConfig[]) => {
    try {
      const res = await fetch('/api/me/dashboard-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: newConfig }),
      })
      if (res.ok) {
        setConfig(newConfig)
        toast.success('Dashboard ko\'rinishi saqlandi')
      }
    } catch (error) {
      toast.error('Dashboard ko\'rinishini saqlashda xatolik')
    }
  }, [])

  return { config, setConfig, fetchConfig, saveConfig }
}
