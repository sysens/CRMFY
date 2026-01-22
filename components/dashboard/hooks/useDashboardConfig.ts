'use client'

import { useState, useCallback } from 'react'
import { toast } from 'sonner'
import { DashboardWidgetConfig, DEFAULT_CONFIG } from '../types'

export function useDashboardConfig() {
  const [config, setConfig] = useState<DashboardWidgetConfig[]>([])

  const fetchConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/me/dashboard-config')
      if (res.ok) {
        const data = await res.json()
        if (data.layout && data.layout.length > 0) {
          setConfig(data.layout)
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
