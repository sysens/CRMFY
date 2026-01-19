"use client"

import * as React from "react"
import { io, Socket } from "socket.io-client"
import { toast } from "sonner"

interface RealtimeContextValue {
  socket: Socket | null
  connected: boolean
  notifications: any[]
  unreadCount: number
  markAllAsRead: () => void
}

const RealtimeContext = React.createContext<RealtimeContextValue>({
  socket: null,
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
  const [socket, setSocket] = React.useState<Socket | null>(null)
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

    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001"
    const s = io(socketUrl, {
      query: { workspaceId },
      transports: ["websocket"],
    })

    s.on("connect", () => {
      setConnected(true)
      console.log("Socket.io connected")
    })

    s.on("disconnect", () => {
      setConnected(false)
      console.log("Socket.io disconnected")
    })

    s.on("notification", (data) => {
      addNotification(data)
    })

    s.on("TASK_REMINDER", (data) => {
      addNotification({
        title: data.title || "Task Reminder",
        message: data.description || "You have a task due now.",
        type: "TASK_REMINDER",
        ...data
      })
    })

    setSocket(s)

    return () => {
      s.disconnect()
    }
  }, [workspaceId, addNotification])

  return (
    <RealtimeContext.Provider value={{ socket, connected, notifications, unreadCount, markAllAsRead }}>
      {children}
    </RealtimeContext.Provider>
  )
}
