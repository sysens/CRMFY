"use client"

import { useState, useEffect } from "react"
import { Facebook } from "lucide-react"
import { FacebookCard } from "@/components/ui/integration-card"
import { t } from "@/lib/i18n/uz"

interface FacebookPage {
  id: string
  name: string
  connectedAt: string
}

interface FacebookStatus {
  connected: boolean
  page?: FacebookPage
}

export function FacebookSettings() {
  const [status, setStatus] = useState<FacebookStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  useEffect(() => {
    fetchStatus()
  }, [])

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/integrations/facebook/status")
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
      }
    } catch (error) {
      console.error("Failed to fetch Facebook status:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const res = await fetch("/api/integrations/facebook/connect")
      if (res.ok) {
        const data = await res.json()
        if (data.authUrl) window.location.href = data.authUrl
      }
    } catch (error) {
      console.error("Failed to connect Facebook:", error)
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      const res = await fetch("/api/integrations/facebook/disconnect", { method: "POST" })
      if (res.ok) setStatus({ connected: false })
    } catch (error) {
      console.error("Failed to disconnect Facebook:", error)
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = status?.connected
  const description = isConnected && status?.page ? status.page.name : t("settings.facebook.description")

  return (
    <FacebookCard
      icon={<Facebook className="h-4 w-4 text-white" />}
      title="Facebook"
      description={description}
      status={isConnected ? "online" : "offline"}
      loading={loading}
      onDisconnect={isConnected ? handleDisconnect : undefined}
      onAction={!isConnected ? handleConnect : undefined}
      actionLabel={t("settings.facebook.connect")}
      actionDisabled={connecting}
      disconnectDisabled={disconnecting}
    />
  )
}
