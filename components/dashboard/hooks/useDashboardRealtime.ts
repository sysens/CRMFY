'use client'

import { useEffect, useRef } from 'react'
import Pusher from 'pusher-js'

const PUSHER_KEY = process.env.NEXT_PUBLIC_PUSHER_KEY
const PUSHER_CLUSTER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER

const DASHBOARD_EVENTS = [
  'deal:created',
  'deal:updated', 
  'deal:deleted',
  'deal_updated',
  'lead:created',
  'lead:updated',
  'lead:converted',
  'task:created',
  'task:completed',
  'new_message',
  'contact_updated'
]

let pusherInstance: Pusher | null = null

function getPusher(): Pusher | null {
  if (!PUSHER_KEY || !PUSHER_CLUSTER) {
    console.error(
      "[useDashboardRealtime] Missing NEXT_PUBLIC_PUSHER_KEY or NEXT_PUBLIC_PUSHER_CLUSTER"
    )
    return null
  }
  if (!pusherInstance) {
    pusherInstance = new Pusher(PUSHER_KEY, {
      cluster: PUSHER_CLUSTER,
    })
  }
  return pusherInstance
}

export function useDashboardRealtime(workspaceId: string | undefined, onUpdate: () => void) {
  const onUpdateRef = useRef(onUpdate)
  
  useEffect(() => {
    onUpdateRef.current = onUpdate
  }, [onUpdate])

  useEffect(() => {
    if (!workspaceId || !PUSHER_KEY) return

    const pusher = getPusher()
    if (!pusher) return
    const channel = pusher.subscribe(`workspace-${workspaceId}`)

    const handler = () => {
      onUpdateRef.current()
    }

    DASHBOARD_EVENTS.forEach(event => {
      channel.bind(event, handler)
    })

    return () => {
      DASHBOARD_EVENTS.forEach(event => {
        channel.unbind(event, handler)
      })
      channel.unsubscribe()
    }
  }, [workspaceId])
}
