"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, Music2 } from "lucide-react"
import { sileo } from "sileo"

import { TikTokCard } from "@/components/ui/integration-card"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface TikTokAccount {
  id: string
  name: string
  status: string
  externalId?: string | null
  createdAt: string
}

interface TikTokStatusResponse {
  accounts: TikTokAccount[]
  configured: {
    business: boolean
    loginKit: boolean
  }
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

async function readStatus(): Promise<TikTokStatusResponse | null> {
  const res = await fetch("/api/integrations/tiktok/status", { credentials: "include" })
  if (!res.ok) return null
  return (await res.json()) as TikTokStatusResponse
}

export function TikTokSettings() {
  const [statusData, setStatusData] = useState<TikTokStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const data = await readStatus()
      if (data) setStatusData(data)
    } catch {
      setErrorMessage("TikTok statusini yuklashda xatolik")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchStatus()

    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const tiktokStatus = params.get("tiktok")
    const message = params.get("message")

    if (tiktokStatus === "error") {
      setErrorMessage(message || "TikTok ulashda xatolik")
      cleanTikTokOAuthParams()
    } else if (tiktokStatus === "success") {
      cleanTikTokOAuthParams()
      void fetchStatus()
    }
  }, [fetchStatus])

  const activeAccount = statusData?.accounts.find((account) => account.status === "connected")
  const hasBusinessConfig = statusData?.configured.business ?? false

  const handleConnect = async () => {
    if (!hasBusinessConfig) {
      const message = "TikTok Business App ID va Secret envda sozlanmagan"
      setErrorMessage(message)
      sileo.error({ title: message })
      return
    }

    setConnecting(true)
    setErrorMessage(null)
    window.location.href = "/api/integrations/tiktok/connect"
  }

  const handleDisconnect = async () => {
    if (!activeAccount) return

    setDisconnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf(`/api/integrations/tiktok/status?id=${activeAccount.id}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setErrorMessage(data.error || "TikTok uzishda xatolik")
        return
      }
      await fetchStatus()
    } catch {
      setErrorMessage("TikTok uzishda xatolik")
    } finally {
      setDisconnecting(false)
    }
  }

  const description = useMemo(() => {
    if (activeAccount) return activeAccount.name || "TikTok Business ulangan"
    if (errorMessage) return errorMessage
    return hasBusinessConfig ? "TikTok Direct Message" : "Business API env talab qilinadi"
  }, [activeAccount, errorMessage, hasBusinessConfig])

  return (
    <TikTokCard
      icon={<Music2 className="h-4 w-4 text-white dark:text-gray-900" />}
      title="TikTok"
      description={description}
      status={activeAccount ? "online" : "offline"}
      statusSubtitle={activeAccount?.externalId ? `ID: ${activeAccount.externalId.slice(-8)}` : undefined}
      loading={loading}
      onDisconnect={activeAccount ? () => void handleDisconnect() : undefined}
      onAction={!activeAccount ? () => void handleConnect() : undefined}
      actionLabel={connecting ? "Ulanmoqda..." : "Ulash"}
      actionDisabled={connecting || loading}
      disconnectDisabled={disconnecting || loading}
      footerNote={
        !activeAccount && hasBusinessConfig
          ? "Business API: DM webhook va javob yuborish"
          : !activeAccount
            ? "TIKTOK_BUSINESS_APP_ID va TIKTOK_BUSINESS_APP_SECRET kerak"
            : undefined
      }
    >
      {!activeAccount ? (
        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            TikTok Business API orqali kelgan Direct Message inboxga tushadi, inboxdan yozilgan javob esa
            TikTok conversationga yuboriladi.
          </span>
        </div>
      ) : null}
    </TikTokCard>
  )
}
