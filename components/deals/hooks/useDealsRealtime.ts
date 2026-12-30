'use client'

import { useEffect, useState } from 'react'
import { usePusher } from '@/lib/client/use-pusher'

/** Ketma-ket kelgan xabarlar bitta yangilashga yig'iladi */
const REFRESH_DELAY_MS = 500

/** Boshqa xodim, robot yoki inbox bitimni o'zgartirsa taxtani qayta yuklaydi. Sudrash tugaguncha kutadi. */
export function useDealsRealtime(
  workspaceId: string | null,
  isDragging: boolean,
  refresh: () => Promise<void>
): void {
  const [pending, setPending] = useState(false)

  usePusher({
    workspaceId,
    enabled: Boolean(workspaceId),
    onDealUpdate: () => setPending(true),
  })

  useEffect(() => {
    if (!pending || isDragging) return
    const timer = setTimeout(() => {
      setPending(false)
      void refresh()
    }, REFRESH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [isDragging, pending, refresh])
}
