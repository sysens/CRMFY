"use client"

import { useState, useEffect } from "react"
import { Instagram } from "lucide-react"
import { InstagramCard } from "@/components/ui/integration-card"

interface InstagramAccount {
  id: string
  username: string
  name?: string
  connectedAt: string
}

interface InstagramStatus {
  connected: boolean
  account?: InstagramAccount
}

export function InstagramSettings() {
  const [status, setStatus] = useState<InstagramStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  useEffect(() => {
    fetchStatus()
  }, [])

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/integrations/instagram/status")
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
      }
    } catch (error) {
      console.error("Failed to fetch Instagram status:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const res = await fetch("/api/integrations/instagram/connect")
      if (res.ok) {
        const data = await res.json()
        if (data.authUrl) window.location.href = data.authUrl
      }
    } catch (error) {
      console.error("Failed to connect Instagram:", error)
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      const res = await fetch("/api/integrations/instagram/disconnect", { method: "POST" })
      if (res.ok) setStatus({ connected: false })
    } catch (error) {
      console.error("Failed to disconnect Instagram:", error)
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = status?.connected
  const description = isConnected && status?.account ? `@${status.account.username}` : "Instagram Direct"

  return (
    <InstagramCard
      icon={<Instagram className="h-4 w-4 text-white" />}
      title="Instagram"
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
