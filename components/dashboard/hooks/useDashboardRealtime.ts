'use client'

import { useCallback, useEffect, useRef } from 'react'
import useSWR from 'swr'
import { usePusher } from '@/lib/client/use-pusher'

const DASHBOARD_REFRESH_THROTTLE_MS = 12000
const ME_KEY = '/api/me'
const PERMISSIONS_KEY = '/api/me/permissions'

type PermissionMatrix = Record<string, Record<string, boolean> | undefined>

interface DashboardRealtimeMe {
  user?: { id?: string; isAdmin?: boolean }
  membership?: { role?: string }
}

const jsonFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

/**
 * Dashboard'ni realtime hodisalarda yangilaydi.
 *
 * Faqat foydalanuvchiga ruxsat berilgan kanallarga obuna bo'linadi (Sidebar bilan bir xil
 * qoida): bitimlar — deals:view_all, inbox — inbox:view_all, bildirishnomalar — shaxsiy kanal.
 * Aks holda ruxsatsiz workspace kanallariga obuna bo'lish /api/pusher/auth'da 403 bilan tugaydi.
 */
export function useDashboardRealtime(workspaceId: string | undefined, onUpdate: () => void) {
  const onUpdateRef = useRef(onUpdate)
  const cooldownUntilRef = useRef<number>(0)
  const scheduledRef = useRef<NodeJS.Timeout | null>(null)

  const { data: meData } = useSWR<DashboardRealtimeMe>(ME_KEY, jsonFetcher, { revalidateOnFocus: false })
  const { data: permissionsData } = useSWR<{ permissions?: PermissionMatrix }>(
    workspaceId ? PERMISSIONS_KEY : null,
    jsonFetcher,
    { revalidateOnFocus: false, shouldRetryOnError: false }
  )

  const isWorkspaceAdmin = Boolean(meData?.user?.isAdmin) || meData?.membership?.role === 'admin'
  const permissions = permissionsData?.permissions
  const canSubscribeDeals = isWorkspaceAdmin || Boolean(permissions?.deals?.view_all)
  const canSubscribeInbox = isWorkspaceAdmin || Boolean(permissions?.inbox?.view_all)
  const userId = meData?.user?.id ?? null

  useEffect(() => {
    onUpdateRef.current = onUpdate
  }, [onUpdate])

  // Barqaror (memoized) handler — har renderda qayta obuna bo'lishning oldini oladi
  const triggerRefresh = useCallback(() => {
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
  }, [])

  usePusher({
    workspaceId: workspaceId ?? null,
    userId,
    // Ruxsatlar ma'lum bo'lmaguncha obuna bo'linmaydi
    enabled: Boolean(workspaceId) && Boolean(meData),
    onDealUpdate: canSubscribeDeals ? triggerRefresh : undefined,
    onNotification: triggerRefresh,
    onConversationUpdate: canSubscribeInbox ? triggerRefresh : undefined,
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
