"use client"

import * as React from "react"
import Pusher from "pusher-js"
import { toast } from "sonner"

interface RealtimeContextValue {
  pusher: Pusher | null
  connected: boolean
  notifications: any[]
  unreadCount: number
  markAllAsRead: () => void
}

const RealtimeContext = React.createContext<RealtimeContextValue>({
  pusher: null,
  connected: false,
  notifications: [],
  unreadCount: 0,
  markAllAsRead: () => {},
})

export const useRealtime = () => React.useContext(RealtimeContext)

export function RealtimeProvider({ 
  children, 
  workspaceId 
}: { 
  children: React.ReactNode
  workspaceId?: string 
}) {
  const [pusher, setPusher] = React.useState<Pusher | null>(null)
  const [connected, setConnected] = React.useState(false)
  const [notifications, setNotifications] = React.useState<any[]>([])
  const [unreadCount, setUnreadCount] = React.useState(0)

  const addNotification = React.useCallback((notif: any) => {
    setNotifications(prev => [notif, ...prev].slice(0, 50))
    setUnreadCount(prev => prev + 1)
    
    toast(notif.title || "New Notification", {
      description: notif.message || notif.description,
    })
  }, [])

  const markAllAsRead = React.useCallback(() => {
    setUnreadCount(0)
  }, [])

  React.useEffect(() => {
    if (!workspaceId) return

    // Initialize Pusher
    const pusherClient = new Pusher(process.env.NEXT_PUBLIC_PUSHER_KEY!, {
      cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
    })

    pusherClient.connection.bind("connected", () => {
      setConnected(true)
      console.log("Pusher connected")
    })

    pusherClient.connection.bind("disconnected", () => {
      setConnected(false)
      console.log("Pusher disconnected")
    })

    // Subscribe to workspace channel
    const channel = pusherClient.subscribe(`workspace-${workspaceId}`)

    channel.bind("notification", (data: any) => {
      addNotification(data)
    })

    channel.bind("TASK_REMINDER", (data: any) => {
      addNotification({
        title: data.title || "Task Reminder",
        message: data.description || "You have a task due now.",
        type: "TASK_REMINDER",
        ...data
      })
    })

    setPusher(pusherClient)

    return () => {
      channel.unbind_all()
      channel.unsubscribe()
      pusherClient.disconnect()
    }
  }, [workspaceId, addNotification])

  return (
    <RealtimeContext.Provider value={{ pusher, connected, notifications, unreadCount, markAllAsRead }}>
      {children}
    </RealtimeContext.Provider>
  )
}
