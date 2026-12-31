"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, Music2 } from "lucide-react"
import { sileo } from "sileo"

import { Button } from "@/components/ui/button"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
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
  canManage?: boolean
  accounts: TikTokAccount[]
  configured: {
    business: boolean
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

function readOAuthError(): string | null {
  if (typeof window === "undefined") return null
  const params = new URLSearchParams(window.location.search)
  return params.get("tiktok") === "error" ? params.get("message") || "TikTok ulashda xatolik" : null
}

export function TikTokSettings() {
  const [statusData, setStatusData] = useState<TikTokStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  // Karta serverda chizilmaydi (SettingsPage avval skelet ko'rsatadi), shuning uchun URL shu yerda o'qiladi
  const [errorMessage, setErrorMessage] = useState(readOAuthError)
  const { confirmAsync } = useConfirmDialog()

  const fetchStatus = useCallback(() =>
    readStatus().then((data) => {
      if (data) setStatusData(data)
    }).catch(() => {
      setErrorMessage("TikTok statusini yuklashda xatolik")
    }).finally(() => {
      setLoading(false)
    }), [])

  useEffect(() => {
    void fetchStatus()

    const tiktokStatus = new URLSearchParams(window.location.search).get("tiktok")
    if (tiktokStatus === "error") {
      cleanTikTokOAuthParams()
    } else if (tiktokStatus === "success") {
      cleanTikTokOAuthParams()
      void fetchStatus()
    }
  }, [fetchStatus])

  const activeAccount = statusData?.accounts.find((account) => account.status === "connected")
  const brokenAccount = statusData?.accounts.find((account) => account.status === "error")
  const shownAccount = activeAccount ?? brokenAccount
  const otherAccounts = statusData?.accounts.filter((account) => account.id !== shownAccount?.id) ?? []
  const hasBusinessConfig = statusData?.configured.business ?? false
  const canManage = statusData?.canManage !== false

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

  const handleDisconnect = async (accountId: string) => {
    const confirmed = await confirmAsync({
      title: "TikTok akkauntni uzish",
      message: "Yangi xabarlar kelmay qoladi. Qayta ulash uchun TikTok'ga yana kirib, ruxsat berish kerak bo'ladi.",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDisconnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf(`/api/integrations/tiktok/status?id=${accountId}`, {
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
    if (brokenAccount) return "Ruxsat tugagan, qayta ulang"
    return hasBusinessConfig ? "TikTok xabarlari" : "Serverda hali sozlanmagan"
  }, [activeAccount, brokenAccount, hasBusinessConfig])

  return (
    <TikTokCard
      icon={<Music2 className="h-4 w-4 text-white dark:text-gray-900" />}
      title="TikTok"
      description={description}
      status={activeAccount ? "online" : "offline"}
      statusSubtitle={shownAccount?.externalId ? `ID: ${shownAccount.externalId.slice(-8)}` : undefined}
      loading={loading}
      onDisconnect={canManage && shownAccount ? () => void handleDisconnect(shownAccount.id) : undefined}
      onAction={canManage && !activeAccount ? () => void handleConnect() : undefined}
      actionLabel={connecting ? "Ulanmoqda..." : brokenAccount ? "Qayta ulash" : "Ulash"}
      actionDisabled={connecting || loading}
      disconnectDisabled={disconnecting || loading}
      footerNote={
        !canManage
          ? undefined
          : !activeAccount && hasBusinessConfig
            ? "Business API: DM webhook va javob yuborish"
            : !activeAccount
              ? "Tizim administratoriga murojaat qiling"
              : undefined
      }
    >
      {!activeAccount || errorMessage || otherAccounts.length > 0 ? (
        <>
          {errorMessage ? (
            <p role="alert" className="text-[11px] text-destructive">{errorMessage}</p>
          ) : null}
          {!activeAccount ? (
            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                {!canManage
                  ? "TikTok'ni administrator ulaydi."
                  : brokenAccount
                    ? "TikTok ulanishi ishlamayapti: xabarlar kelmaydi va yuborilmaydi. \"Qayta ulash\" tugmasini bosib, xabarlarga barcha ruxsatlarni bering."
                    : "TikTok'da yozilgan shaxsiy xabarlar Xabarlar bo'limiga tushadi, u yerdan yozilgan javob esa TikTok suhbatiga yuboriladi."}
              </span>
            </div>
          ) : null}
          {otherAccounts.map((account) => (
            <div
              key={account.id}
              className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400"
            >
              <span>{account.status === "error" ? `${account.name}: ruxsat tugagan` : account.name}</span>
              {canManage ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs hover:text-destructive"
                  aria-label={`Uzish: ${account.name}`}
                  onClick={() => void handleDisconnect(account.id)}
                  disabled={disconnecting || loading}
                >
                  Uzish
                </Button>
              ) : null}
            </div>
          ))}
        </>
      ) : null}
    </TikTokCard>
  )
}
