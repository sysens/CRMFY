"use client"

import * as React from "react"
import Pusher from "pusher-js"
import { toast } from "sonner"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface Notification {
  title?: string
  message?: string
  description?: string
  type?: string
  taskId?: string
  ts?: string
}

interface RealtimeContextValue {
  pusher: Pusher | null
  connected: boolean
  notifications: Notification[]
  unreadCount: number
  markAllAsRead: () => void
  sendTypingIndicator: (conversationId: string, isTyping: boolean) => void
}

const RealtimeContext = React.createContext<RealtimeContextValue>({
  pusher: null,
  connected: false,
  notifications: [],
  unreadCount: 0,
  markAllAsRead: () => {},
  sendTypingIndicator: () => {},
})

export const useRealtime = () => React.useContext(RealtimeContext)

export function RealtimeProvider({ 
  children, 
  workspaceId 
}: { 
  children: React.ReactNode
  workspaceId?: string 
}) {
  const pusherKey = process.env.NEXT_PUBLIC_PUSHER_KEY
  const pusherCluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER
  const [pusher, setPusher] = React.useState<Pusher | null>(null)
  const [connected, setConnected] = React.useState(false)
  const [notifications, setNotifications] = React.useState<Notification[]>([])
  const [unreadCount, setUnreadCount] = React.useState(0)

  const addNotification = React.useCallback((notif: Notification) => {
    setNotifications(prev => [notif, ...prev].slice(0, 50))
    setUnreadCount(prev => prev + 1)
    
    toast(notif.title || "New Notification", {
      description: notif.message || notif.description,
    })
  }, [])

  const markAllAsRead = React.useCallback(() => {
    setUnreadCount(0)
  }, [])

  const sendTypingIndicator = React.useCallback((conversationId: string, isTyping: boolean) => {
    if (!pusher || !workspaceId) return
    
    // Pusher da client-to-client events uchun API route kerak
    fetchWithCsrf("/api/pusher/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId, isTyping }),
    }).catch(console.error)
  }, [pusher, workspaceId])

  React.useEffect(() => {
    if (!workspaceId) return
    if (!pusherKey || !pusherCluster) {
      console.error(
        "[RealtimeProvider] Missing NEXT_PUBLIC_PUSHER_KEY or NEXT_PUBLIC_PUSHER_CLUSTER"
      )
      return
    }
    // Initialize Pusher
    const pusherClient = new Pusher(pusherKey, {
      cluster: pusherCluster,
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

    channel.bind("notification", (data: Notification) => {
      addNotification(data)
    })

    channel.bind("TASK_REMINDER", (data: Notification) => {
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
  }, [workspaceId, addNotification, pusherKey, pusherCluster])

  return (
    <RealtimeContext.Provider value={{ pusher, connected, notifications, unreadCount, markAllAsRead, sendTypingIndicator }}>
      {children}
    </RealtimeContext.Provider>
  )
}
