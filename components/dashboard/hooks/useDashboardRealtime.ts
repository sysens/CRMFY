'use client'

import { useEffect, useRef } from 'react'
import { usePusher } from '@/lib/client/use-pusher'

const DASHBOARD_REFRESH_THROTTLE_MS = 12000

export function useDashboardRealtime(workspaceId: string | undefined, onUpdate: () => void) {
  const onUpdateRef = useRef(onUpdate)
  const cooldownUntilRef = useRef<number>(0)
  const scheduledRef = useRef<NodeJS.Timeout | null>(null)
  
  useEffect(() => {
    onUpdateRef.current = onUpdate
  }, [onUpdate])

  const triggerRefresh = () => {
    const now = Date.now()
    if (now >= cooldownUntilRef.current) {
      cooldownUntilRef.current = now + DASHBOARD_REFRESH_THROTTLE_MS
      onUpdateRef.current()
      return
    }

    if (scheduledRef.current) return
    const waitMs = Math.max(0, cooldownUntilRef.current - now)
    scheduledRef.current = setTimeout(() => {
      scheduledRef.current = null
      cooldownUntilRef.current = Date.now() + DASHBOARD_REFRESH_THROTTLE_MS
      onUpdateRef.current()
    }, waitMs)
  }

  usePusher({
    workspaceId: workspaceId ?? null,
    enabled: Boolean(workspaceId),
    onDealUpdate: triggerRefresh,
    onNotification: triggerRefresh,
    onConversationUpdate: triggerRefresh,
  })

  useEffect(() => {
    return () => {
      if (scheduledRef.current) {
        clearTimeout(scheduledRef.current)
        scheduledRef.current = null
      }
    }
  }, [])
}
