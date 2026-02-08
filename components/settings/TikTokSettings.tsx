"use client"

import { useState, useEffect } from "react"
import { Music2 } from "lucide-react"
import { TikTokCard } from "@/components/ui/integration-card"

interface TikTokAccount {
  id: string
  username: string
  displayName?: string
  connectedAt: string
}

interface TikTokStatus {
  connected: boolean
  account?: TikTokAccount
}

export function TikTokSettings() {
  const [status, setStatus] = useState<TikTokStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  useEffect(() => {
    fetchStatus()
  }, [])

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/integrations/tiktok/status")
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
      }
    } catch (error) {
      console.error("Failed to fetch TikTok status:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const res = await fetch("/api/integrations/tiktok/connect")
      if (res.ok) {
        const data = await res.json()
        if (data.authUrl) window.location.href = data.authUrl
      }
    } catch (error) {
      console.error("Failed to connect TikTok:", error)
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      const res = await fetch("/api/integrations/tiktok/disconnect", { method: "POST" })
      if (res.ok) setStatus({ connected: false })
    } catch (error) {
      console.error("Failed to disconnect TikTok:", error)
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = status?.connected
  const description = isConnected && status?.account ? `@${status.account.username}` : "TikTok biznes"

  return (
    <TikTokCard
      icon={<Music2 className="h-4 w-4 text-white dark:text-gray-900" />}
      title="TikTok"
      description={description}
      status={isConnected ? "online" : "offline"}
      loading={loading}
      onDisconnect={isConnected ? handleDisconnect : undefined}
      onAction={!isConnected ? handleConnect : undefined}
      actionLabel="Ulash"
      actionDisabled={connecting}
      disconnectDisabled={disconnecting}
    />
  )
}
