"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink } from "lucide-react"
import { AiFillInstagram } from "react-icons/ai"

import { InstagramCard } from "@/components/ui/integration-card"
import { Button } from "@/components/ui/button"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

interface InstagramAccount {
  id: string
  username: string
  pageId?: string
  pageName?: string
}

interface ConnectedInstagramAccount {
  id: string
  name: string
  status: string
  externalId: string
  username?: string
  createdAt: string
}

interface InstagramStatusResponse {
  account: ConnectedInstagramAccount | null
}

type ConnectResponse =
  | {
      success?: boolean
      step?: string
      error?: string
      oauthUrl?: string
      instagramAccounts?: InstagramAccount[]
    }
  | Record<string, unknown>

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function getResponseError(payload: unknown): string | null {
  if (!isObjectRecord(payload)) return null
  const error = payload.error
  return typeof error === "string" ? error : null
}

function getResponseStep(payload: unknown): string | null {
  if (!isObjectRecord(payload)) return null
  const step = payload.step
  return typeof step === "string" ? step : null
}

function getResponseOauthUrl(payload: unknown): string | null {
  if (!isObjectRecord(payload)) return null
  const oauthUrl = payload.oauthUrl
  return typeof oauthUrl === "string" ? oauthUrl : null
}

function getResponseSelectionTicket(payload: unknown): string | null {
  if (!isObjectRecord(payload)) return null
  const selectionTicket = payload.selectionTicket
  return typeof selectionTicket === "string" ? selectionTicket : null
}

function getResponseInstagramAccounts(payload: unknown): InstagramAccount[] {
  if (!isObjectRecord(payload)) return []
  const raw = payload.instagramAccounts
  if (!Array.isArray(raw)) return []

  return raw
    .filter((item) => isObjectRecord(item))
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : "",
      username: typeof item.username === "string" ? item.username : "",
      pageId: typeof item.pageId === "string" ? item.pageId : undefined,
      pageName: typeof item.pageName === "string" ? item.pageName : undefined,
    }))
    .filter((item) => item.id.length > 0 && item.username.length > 0)
}

function cleanInstagramOAuthParams() {
  if (typeof window === "undefined") return

  const url = new URL(window.location.href)
  const keys = ["instagram_code", "instagram_state", "instagram_error"]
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
  if (changed) {
    url.hash = hashParams.toString()
  } else if (url.hash) {
    const nextHashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)
    for (const key of keys) {
      if (nextHashParams.has(key)) {
        nextHashParams.delete(key)
        changed = true
      }
    }
    url.hash = nextHashParams.toString()
  }
  if (changed) {
    window.history.replaceState({}, "", url.toString())
  }
}

const ZERNIO_PRICING_URL = "https://zernio.com/pricing"

function openZernioPricing() {
  window.open(ZERNIO_PRICING_URL, "_blank", "noopener,noreferrer")
}

export function InstagramSettings() {
  const [statusData, setStatusData] = useState<InstagramStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [callbackLoading, setCallbackLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [accountOptions, setAccountOptions] = useState<InstagramAccount[]>([])
  const [accountPickerOpen, setAccountPickerOpen] = useState(false)
  const [selectionTicket, setSelectionTicket] = useState<string | null>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/instagram/status")
      if (!res.ok) return
      const data = (await res.json()) as InstagramStatusResponse
      setStatusData(data)
    } catch {
      console.error("Failed to fetch Instagram status")
    } finally {
      setLoading(false)
    }
  }, [])

  const finalizeAccountSelection = useCallback(
    async (account: InstagramAccount, ticketOverride?: string) => {
      const ticket = ticketOverride ?? selectionTicket
      if (!ticket || !account.id || !account.username) {
        setErrorMessage("Instagram akkaunt ma'lumotlari to'liq emas")
        return
      }

      setConnecting(true)
      setErrorMessage(null)
      try {
        const res = await fetchWithCsrf("/api/integrations/instagram/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            step: "select_account",
            selectionTicket: ticket,
            instagramAccountId: account.id,
          }),
        })
        const data = (await res.json().catch(() => null)) as ConnectResponse | null
        const errorMessage = getResponseError(data)
        if (!res.ok || errorMessage) {
          setErrorMessage(errorMessage || "Instagram ulashda xatolik")
          return
        }

        setAccountPickerOpen(false)
        setAccountOptions([])
        setSelectionTicket(null)
        cleanInstagramOAuthParams()
        await fetchStatus()
      } catch {
        setErrorMessage("Instagram ulashda xatolik")
      } finally {
        setConnecting(false)
      }
    },
    [fetchStatus, selectionTicket]
  )

  const handleOAuthCallback = useCallback(
    async (code: string, state: string) => {
      setCallbackLoading(true)
      setErrorMessage(null)
      try {
        const res = await fetchWithCsrf("/api/integrations/instagram/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            step: "callback",
            code,
            state,
          }),
        })
        const data = (await res.json().catch(() => null)) as ConnectResponse | null
        const errorMessage = getResponseError(data)
        if (!res.ok || errorMessage) {
          setErrorMessage(errorMessage || "Instagram callback xatoligi")
          cleanInstagramOAuthParams()
          return
        }

        const step = getResponseStep(data)
        if (step === "connected") {
          cleanInstagramOAuthParams()
          await fetchStatus()
          return
        }

        if (step === "select_account") {
          const accounts = getResponseInstagramAccounts(data)
          const ticket = getResponseSelectionTicket(data)
          if (!ticket) {
            setErrorMessage("Instagram tanlov holati topilmadi")
            cleanInstagramOAuthParams()
            return
          }
          if (accounts.length === 0) {
            setErrorMessage("Instagram Business akkaunt topilmadi")
            cleanInstagramOAuthParams()
            return
          }

          if (accounts.length === 1) {
            await finalizeAccountSelection(accounts[0], ticket)
            return
          }

          setSelectionTicket(ticket)
          setAccountOptions(accounts)
          setAccountPickerOpen(true)
        }
      } catch {
        setErrorMessage("Instagram callback xatoligi")
        cleanInstagramOAuthParams()
      } finally {
        setCallbackLoading(false)
      }
    },
    [fetchStatus, finalizeAccountSelection]
  )

  useEffect(() => {
    void fetchStatus()

    if (typeof window === "undefined") return
    const url = new URL(window.location.href)
    const params = url.searchParams
    const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)
    const oauthError = params.get("instagram_error") ?? hashParams.get("instagram_error")
    if (oauthError) {
      setErrorMessage(oauthError)
      cleanInstagramOAuthParams()
      return
    }

    const code = params.get("instagram_code") ?? hashParams.get("instagram_code")
    const state = params.get("instagram_state") ?? hashParams.get("instagram_state")
    if (code && state) {
      void handleOAuthCallback(code, state)
    }
  }, [fetchStatus, handleOAuthCallback])

  const handleConnect = async () => {
    setConnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/instagram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "initiate" }),
      })
      const data = (await res.json().catch(() => null)) as ConnectResponse | null
      const errorMessage = getResponseError(data)
      if (!res.ok || errorMessage) {
        setErrorMessage(errorMessage || "Instagram ulashni boshlashda xatolik")
        return
      }

      const step = getResponseStep(data)
      const oauthUrl = getResponseOauthUrl(data)
      if (step === "redirect" && oauthUrl) {
        window.location.href = oauthUrl
        return
      }

      setErrorMessage("Instagram ulashni boshlashda xatolik")
    } catch {
      setErrorMessage("Instagram ulashni boshlashda xatolik")
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    setErrorMessage(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/instagram/status", {
        method: "DELETE",
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setErrorMessage(data.error || "Instagram uzishda xatolik")
        return
      }
      setStatusData({ account: null })
    } catch {
      setErrorMessage("Instagram uzishda xatolik")
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = Boolean(statusData?.account)
  const description = useMemo(() => {
    if (!isConnected) {
      return errorMessage || "Instagram Direct"
    }

    const username = statusData?.account?.username
    return username ? `@${username}` : "Instagram ulangan"
  }, [errorMessage, isConnected, statusData?.account?.username])

  return (
    <>
      <InstagramCard
        icon={<AiFillInstagram className="h-4 w-4 text-white" />}
        title="Instagram"
        description={description}
        status={isConnected ? "online" : "offline"}
        loading={loading || callbackLoading}
        onDisconnect={isConnected ? handleDisconnect : undefined}
        onAction={!isConnected ? handleConnect : undefined}
        actionLabel="Meta OAuth"
        onManage={!isConnected ? openZernioPricing : undefined}
        manageLabel="Zernio"
        actionDisabled={connecting || callbackLoading}
        disconnectDisabled={disconnecting || callbackLoading}
        footerNote={!isConnected ? "Zernio: ilk 2 akkaunt bepul" : undefined}
      >
        {!isConnected ? (
          <div className="flex items-start gap-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
            <span>
              Zernio orqali Instagram DMs, comments, analytics va scheduling ulash mumkin.
            </span>
          </div>
        ) : null}
      </InstagramCard>

      <Dialog open={accountPickerOpen} onOpenChange={setAccountPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Instagram akkauntni tanlang</DialogTitle>
            <DialogDescription>
              Ulanadigan Instagram Business akkauntni tanlang.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            {accountOptions.map((account) => (
              <button
                key={account.id}
                type="button"
                className="w-full rounded-lg border p-3 text-left hover:bg-neutral-200 dark:bg-neutral-800"
                onClick={() => void finalizeAccountSelection(account)}
                disabled={connecting}
              >
                <div className="font-medium">@{account.username}</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  {account.pageName ? `Sahifa: ${account.pageName}` : `Page ID: ${account.pageId ?? "-"}`}
                </div>
              </button>
            ))}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAccountPickerOpen(false)
                cleanInstagramOAuthParams()
              }}
            >
              Bekor qilish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
