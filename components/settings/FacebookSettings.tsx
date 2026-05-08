"use client"

import { useCallback, useEffect, useState } from "react"
import { ExternalLink } from "lucide-react"
import { SiFacebook } from "react-icons/si"

import { FacebookCard } from "@/components/ui/integration-card"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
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

interface FacebookStatusApiResponse {
  account: {
    id: string
    name: string
    status: string
    pageName?: string
    createdAt: string
  } | null
}

interface FacebookPageOption {
  id: string
  name: string
}

interface FacebookConnectResponse {
  error?: string
  step?: string
  oauthUrl?: string
  state?: string
  pages?: FacebookPageOption[]
}

function cleanFacebookOAuthParams() {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  const keys = ["facebook_code", "facebook_state", "facebook_error"]
  let changed = false
  const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)
  for (const key of keys) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key)
      changed = true
    }
    if (hashParams.has(key)) {
      hashParams.delete(key)
      changed = true
    }
  }
  if (url.hash && !changed) {
    const nextHashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)
    for (const key of keys) {
      if (nextHashParams.has(key)) {
        nextHashParams.delete(key)
        changed = true
      }
    }
    url.hash = nextHashParams.toString()
  } else if (changed) {
    url.hash = hashParams.toString()
  }
  if (changed) {
    window.history.replaceState({}, "", url.toString())
  }
}

const ZERNIO_PRICING_URL = "https://zernio.com/pricing"

function openZernioPricing() {
  window.open(ZERNIO_PRICING_URL, "_blank", "noopener,noreferrer")
}

export function FacebookSettings() {
  const [status, setStatus] = useState<FacebookStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/facebook/status")
      if (!res.ok) return

      const data = (await res.json()) as FacebookStatusApiResponse
      if (!data.account) {
        setStatus({ connected: false })
        return
      }
      setStatus({
        connected: true,
        page: {
          id: data.account.id,
          name: data.account.pageName || data.account.name,
          connectedAt: data.account.createdAt,
        },
      })
    } catch (error) {
      console.error("Failed to fetch Facebook status:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  const handleOAuthCallback = useCallback(
    async (code: string, state: string) => {
      try {
        const callbackRes = await fetchWithCsrf("/api/integrations/facebook/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ step: "callback", code, state }),
        })
        const callbackData = (await callbackRes.json().catch(() => ({}))) as FacebookConnectResponse
        if (!callbackRes.ok || callbackData.error) {
          cleanFacebookOAuthParams()
          return
        }

        if (callbackData.step === "select_page") {
          const firstPage = callbackData.pages?.[0]
          if (!firstPage || !callbackData.state) {
            cleanFacebookOAuthParams()
            return
          }

          await fetchWithCsrf("/api/integrations/facebook/connect", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              step: "select_page",
              state: callbackData.state,
              pageId: firstPage.id,
              pageName: firstPage.name,
            }),
          })
        }

        cleanFacebookOAuthParams()
        await fetchStatus()
      } catch (error) {
        cleanFacebookOAuthParams()
        console.error("Failed to finalize Facebook callback:", error)
      }
    },
    [fetchStatus]
  )

  useEffect(() => {
    void fetchStatus()
    if (typeof window === "undefined") return

    const url = new URL(window.location.href)
    const params = url.searchParams
    const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)
    const oauthError = params.get("facebook_error") ?? hashParams.get("facebook_error")
    if (oauthError) {
      cleanFacebookOAuthParams()
      return
    }

    const code = params.get("facebook_code") ?? hashParams.get("facebook_code")
    const state = params.get("facebook_state") ?? hashParams.get("facebook_state")
    if (code && state) {
      void handleOAuthCallback(code, state)
    }
  }, [fetchStatus, handleOAuthCallback])

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const res = await fetchWithCsrf("/api/integrations/facebook/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "initiate" }),
      })
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as FacebookConnectResponse
        if (data.oauthUrl) {
          window.location.href = data.oauthUrl
        }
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
      const res = await fetchWithCsrf("/api/integrations/facebook/status", { method: "DELETE" })
      if (res.ok) {
        setStatus({ connected: false })
      }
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
      icon={<SiFacebook className="h-4 w-4 text-white" />}
      title="Facebook"
      description={description}
      status={isConnected ? "online" : "offline"}
      loading={loading}
      onDisconnect={isConnected ? handleDisconnect : undefined}
      onAction={!isConnected ? handleConnect : undefined}
      actionLabel="Meta OAuth"
      onManage={!isConnected ? openZernioPricing : undefined}
      manageLabel="Zernio"
      actionDisabled={connecting}
      disconnectDisabled={disconnecting}
      footerNote={!isConnected ? "Zernio: ilk 2 akkaunt bepul" : undefined}
    >
      {!isConnected ? (
        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
          <span>
            Zernio orqali Facebook Pages uchun DMs, comments, analytics va scheduling ulash mumkin.
          </span>
        </div>
      ) : null}
    </FacebookCard>
  )
}
