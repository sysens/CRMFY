'use client'

import { useEffect, useRef } from 'react'
import { usePusher } from '@/lib/client/use-pusher'

export function useDashboardRealtime(workspaceId: string | undefined, onUpdate: () => void) {
  const onUpdateRef = useRef(onUpdate)
  const throttleRef = useRef<NodeJS.Timeout | null>(null)
  
  useEffect(() => {
    onUpdateRef.current = onUpdate
  }, [onUpdate])

  const triggerRefresh = () => {
    if (throttleRef.current) return
    throttleRef.current = setTimeout(() => {
      throttleRef.current = null
      onUpdateRef.current()
    }, 500)
  }

  usePusher({
    workspaceId: workspaceId ?? null,
    enabled: Boolean(workspaceId),
    onMessage: triggerRefresh,
    onDealUpdate: triggerRefresh,
    onConversationUpdate: triggerRefresh,
  })

  useEffect(() => {
    return () => {
      if (throttleRef.current) {
        clearTimeout(throttleRef.current)
        throttleRef.current = null
      }
    }
  }, [])
}
