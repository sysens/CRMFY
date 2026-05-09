"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, Key, Music2 } from "lucide-react"
import { sileo } from "sileo"

import { TikTokCard } from "@/components/ui/integration-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

interface ZernioStatusResponse {
  account: {
    id: string
    name: string
    status: string
    externalId?: string
    username?: string
    displayName?: string
    createdAt: string
    zernioAccountId?: string
  } | null
  hasApiKey: boolean
}

function cleanZernioOAuthParams() {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  const keys = ["zernio", "platform", "message"]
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

const ZERNIO_PRICING_URL = "https://zernio.com/pricing"

function openZernioPricing() {
  window.open(ZERNIO_PRICING_URL, "_blank", "noopener,noreferrer")
}

export function TikTokSettings() {
  const [statusData, setStatusData] = useState<ZernioStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false)
  const [apiKeyInput, setApiKeyInput] = useState("")
  const [savingApiKey, setSavingApiKey] = useState(false)

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/zernio/status?platform=tiktok")
      if (res.ok) {
        const data = (await res.json()) as ZernioStatusResponse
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
    const zernioStatus = params.get("zernio")
    const platform = params.get("platform")
    const message = params.get("message")

    if (platform === "tiktok") {
      if (zernioStatus === "error") {
        setErrorMessage(message || "TikTok ulashda xatolik")
        cleanZernioOAuthParams()
      } else if (zernioStatus === "success") {
        cleanZernioOAuthParams()
        void fetchStatus()
      }
    }
  }, [fetchStatus])

  const handleSaveApiKey = async () => {
    if (!apiKeyInput.trim()) return

    setSavingApiKey(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/zernio/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "save_api_key",
          apiKey: apiKeyInput.trim(),
          platform: "tiktok",
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; success?: boolean }
      if (!res.ok || data.error) {
        setErrorMessage(data.error || "API kalit saqlashda xatolik")
        return
      }

      setApiKeyDialogOpen(false)
      setApiKeyInput("")
      await fetchStatus()
    } catch {
      setErrorMessage("API kalit saqlashda xatolik")
    } finally {
      setSavingApiKey(false)
    }
  }

  const handleConnect = async () => {
    if (!statusData?.hasApiKey) {
      setApiKeyDialogOpen(true)
      return
    }

    setConnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/zernio/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "connect",
          platform: "tiktok",
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        step?: string
        oauthUrl?: string
      }
      if (!res.ok || data.error) {
        const errorMsg = data.error || "TikTok ulashni boshlashda xatolik"
        setErrorMessage(errorMsg)
        sileo.error({ title: errorMsg })
        return
      }

      if (data.step === "redirect" && data.oauthUrl) {
        window.location.href = data.oauthUrl
        return
      }

      setErrorMessage("TikTok ulashni boshlashda xatolik")
      sileo.error({ title: "TikTok ulashni boshlashda xatolik" })
    } catch {
      setErrorMessage("TikTok ulashni boshlashda xatolik")
      sileo.error({ title: "TikTok ulashni boshlashda xatolik" })
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/zernio/status?platform=tiktok", {
        method: "DELETE",
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setErrorMessage(data.error || "TikTok uzishda xatolik")
        return
      }
      setStatusData(null)
      await fetchStatus()
    } catch {
      setErrorMessage("TikTok uzishda xatolik")
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = statusData?.account?.status === "connected"
  const hasApiKey = statusData?.hasApiKey ?? false

  const description = useMemo(() => {
    if (isConnected) {
      return statusData?.account?.username || statusData?.account?.displayName || "TikTok ulangan"
    }
    return errorMessage || "TikTok DM"
  }, [isConnected, errorMessage, statusData?.account?.username, statusData?.account?.displayName])

  const actionLabel = hasApiKey ? "Ulash" : "API Kalit"

  return (
    <>
      <TikTokCard
        icon={<Music2 className="h-4 w-4 text-white dark:text-gray-900" />}
        title="TikTok"
        description={description}
        status={isConnected ? "online" : "offline"}
        loading={loading}
        onDisconnect={isConnected ? handleDisconnect : undefined}
        onAction={!isConnected ? handleConnect : undefined}
        actionLabel={actionLabel}
        onManage={!isConnected ? openZernioPricing : undefined}
        manageLabel="Zernio"
        actionDisabled={connecting || loading}
        disconnectDisabled={disconnecting || loading}
        footerNote={!isConnected && hasApiKey ? "API kalit saqlangan" : !isConnected ? errorMessage || "Zernio: ilk 2 akkaunt bepul" : undefined}
      >
        {!isConnected ? (
          <div className="flex items-start gap-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              Zernio orqali TikTok scheduling, analytics va video post qilish mumkin.
            </span>
          </div>
        ) : null}
      </TikTokCard>

      <Dialog open={apiKeyDialogOpen} onOpenChange={setApiKeyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="h-5 w-5 text-gray-700 dark:text-gray-300" />
              TikTok — Zernio API Kalit
            </DialogTitle>
            <DialogDescription>
              Zernio API kalitingizni kiriting. Kalitni{" "}
              <a
                href="https://zernio.com/signup"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                zernio.com/signup
              </a>{" "}
              dan olishingiz mumkin.
            </DialogDescription>
          </DialogHeader>

          <Input
            placeholder="zrn_..."
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSaveApiKey()
            }}
            autoFocus
          />

          {errorMessage ? (
            <p className="text-xs text-destructive">{errorMessage}</p>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setApiKeyDialogOpen(false)
                setErrorMessage(null)
              }}
            >
              Bekor qilish
            </Button>
            <Button
              onClick={() => void handleSaveApiKey()}
              disabled={savingApiKey || !apiKeyInput.trim()}
            >
              {savingApiKey ? "Saqlanmoqda..." : "Saqlash"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
