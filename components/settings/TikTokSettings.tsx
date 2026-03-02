"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Music2 } from "lucide-react"

import { TikTokCard } from "@/components/ui/integration-card"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface TikTokChannelAccount {
  id: string
  name: string
  status: string
  createdAt: string
}

interface TikTokStatusResponse {
  accounts: TikTokChannelAccount[]
}

function cleanTikTokOAuthParams() {
  if (typeof window === "undefined") return

  const url = new URL(window.location.href)
  const keys = ["tiktok", "message"]
  let changed = false

  for (const key of keys) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key)
      changed = true
    }
  }

  if (changed) {
    window.history.replaceState({}, "", url.toString())
  }
}

export function TikTokSettings() {
  const [statusData, setStatusData] = useState<TikTokStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/tiktok/status")
      if (res.ok) {
        const data = (await res.json()) as TikTokStatusResponse
        setStatusData(data)
      }
    } catch (error) {
      console.error("Failed to fetch TikTok status:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchStatus()

    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const status = params.get("tiktok")
    const message = params.get("message")

    if (status === "error") {
      setErrorMessage(message || "TikTok ulashda xatolik")
      cleanTikTokOAuthParams()
      return
    }

    if (status === "success") {
      cleanTikTokOAuthParams()
      void fetchStatus()
    }
  }, [fetchStatus])

  const handleConnect = () => {
    setConnecting(true)
    setErrorMessage(null)
    window.location.href = "/api/integrations/tiktok/connect"
  }

  const handleDisconnect = async () => {
    const activeAccount = statusData?.accounts?.[0]
    if (!activeAccount?.id) return

    setDisconnecting(true)
    setErrorMessage(null)
    try {
      const params = new URLSearchParams({ id: activeAccount.id })
      const res = await fetchWithCsrf(`/api/integrations/tiktok/status?${params.toString()}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setErrorMessage(data.error || "TikTok uzishda xatolik")
        return
      }

      setStatusData({ accounts: [] })
    } catch (error) {
      setErrorMessage("TikTok uzishda xatolik")
    } finally {
      setDisconnecting(false)
    }
  }

  const activeAccount = useMemo(() => statusData?.accounts?.[0] || null, [statusData])
  const isConnected = Boolean(activeAccount)
  const description = isConnected
    ? activeAccount?.name || "TikTok ulangan"
    : errorMessage || "TikTok DM"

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
      actionDisabled={connecting || loading}
      disconnectDisabled={disconnecting || loading}
      footerNote={!isConnected ? errorMessage || undefined : undefined}
    />
  )
}
