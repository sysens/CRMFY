"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Key } from "lucide-react"
import { SiFacebook } from "react-icons/si"
import { sileo } from "sileo"

import { FacebookCard } from "@/components/ui/integration-card"
import { Button } from "@/components/ui/button"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { t } from "@/lib/i18n/uz"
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
  canManage?: boolean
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

function readOAuthError(): string | null {
  if (typeof window === "undefined") return null
  const params = new URLSearchParams(window.location.search)
  if (params.get("platform") !== "facebook" || params.get("zernio") !== "error") return null
  return params.get("message") || "Facebook ulashda xatolik"
}

export function FacebookSettings() {
  const [statusData, setStatusData] = useState<ZernioStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  // Karta serverda chizilmaydi (SettingsPage avval skelet ko'rsatadi), shuning uchun URL shu yerda o'qiladi
  const [errorMessage, setErrorMessage] = useState(readOAuthError)
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false)
  const [apiKeyInput, setApiKeyInput] = useState("")
  const [savingApiKey, setSavingApiKey] = useState(false)
  const { confirmAsync } = useConfirmDialog()

  const fetchStatus = useCallback(() =>
    fetch("/api/integrations/zernio/status?platform=facebook").then(async (res) => {
      if (!res.ok) return
      const data = (await res.json()) as ZernioStatusResponse
      setStatusData(data)
    }).catch((error: unknown) => {
      console.error("Failed to fetch Facebook status:", error)
    }).finally(() => {
      setLoading(false)
    }), [])

  useEffect(() => {
    void fetchStatus()

    const params = new URLSearchParams(window.location.search)
    const oauthError = readOAuthError()

    if (oauthError) {
      // Kartochkadagi matn qisqarib qoladi, sabab to'liq ko'rinishi kerak.
      sileo.error({ title: oauthError })
      cleanZernioOAuthParams()
    } else if (params.get("platform") === "facebook" && params.get("zernio") === "success") {
      sileo.success({ title: "Facebook ulandi" })
      cleanZernioOAuthParams()
      void fetchStatus()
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
          platform: "facebook",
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

  const handleReplaceApiKey = () => {
    setErrorMessage(null)
    setApiKeyDialogOpen(true)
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
          platform: "facebook",
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        step?: string
        oauthUrl?: string
      }
      if (!res.ok || data.error) {
        const errorMsg = data.error || "Facebook ulashni boshlashda xatolik"
        setErrorMessage(errorMsg)
        sileo.error({ title: errorMsg })
        return
      }

      if (data.step === "redirect" && data.oauthUrl) {
        window.location.href = data.oauthUrl
        return
      }

      setErrorMessage("Facebook ulashni boshlashda xatolik")
      sileo.error({ title: "Facebook ulashni boshlashda xatolik" })
    } catch {
      setErrorMessage("Facebook ulashni boshlashda xatolik")
      sileo.error({ title: "Facebook ulashni boshlashda xatolik" })
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    const confirmed = await confirmAsync({
      title: "Facebookni uzish",
      message: "Yangi xabarlar kelmay qoladi. Qayta ulash uchun API kalit va Facebook'ga kirish yana kerak bo'ladi.",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDisconnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/zernio/status?platform=facebook", {
        method: "DELETE",
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setErrorMessage(data.error || "Facebook uzishda xatolik")
        return
      }
      setStatusData(null)
      await fetchStatus()
    } catch {
      setErrorMessage("Facebook uzishda xatolik")
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = statusData?.account?.status === "connected"
  const isBroken = statusData?.account?.status === "error"
  const hasApiKey = statusData?.hasApiKey ?? false
  const canManage = statusData?.canManage !== false

  const description = useMemo(() => {
    if (isConnected) {
      return statusData?.account?.displayName || statusData?.account?.name || "Facebook ulangan"
    }
    if (errorMessage) return errorMessage
    if (isBroken) return hasApiKey ? "Ulanish uzilgan, qayta ulang" : "API kalit yaroqsiz, yangisini kiriting"
    return t("settings.facebook.description")
  }, [isConnected, isBroken, hasApiKey, errorMessage, statusData?.account?.displayName, statusData?.account?.name])

  const actionLabel = !hasApiKey ? "API Kalit" : isBroken ? "Qayta ulash" : "Ulash"

  return (
    <>
      <FacebookCard
        icon={<SiFacebook className="h-4 w-4 text-white" />}
        title="Facebook"
        description={description}
        status={isConnected ? "online" : "offline"}
        loading={loading}
        onDisconnect={canManage && (isConnected || isBroken) ? handleDisconnect : undefined}
        onAction={canManage && !isConnected ? handleConnect : undefined}
        actionLabel={actionLabel}
        onManage={canManage && !isConnected && hasApiKey ? handleReplaceApiKey : undefined}
        manageLabel="Kalitni almashtirish"
        actionDisabled={connecting || loading}
        disconnectDisabled={disconnecting}
        footerNote={canManage && !isConnected && hasApiKey ? "API kalit saqlangan" : undefined}
      >
        {!canManage && !isConnected ? (
          <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            Facebook&apos;ni administrator ulaydi.
          </p>
        ) : null}
      </FacebookCard>

      <Dialog open={apiKeyDialogOpen} onOpenChange={setApiKeyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="h-5 w-5 text-primary" />
              Facebook — Zernio API Kalit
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
            aria-label="Zernio API kalit"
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
