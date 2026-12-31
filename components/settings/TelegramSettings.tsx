"use client"

import { useEffect, useState, useCallback } from "react"
import { Loader2, Send, Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { TelegramCard } from "@/components/ui/integration-card"
import { usePusher } from "@/lib/client/use-pusher"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { clearSessionNotification, showSessionNotification } from "@/lib/client/session-notifications"
import { useUnsavedChanges } from "./unsaved-changes"

interface TelegramAccount {
  id: string
  name: string
  status: string
  createdAt: string
}

interface TelegramSessionInfo {
  phone: string
  status: string
  connectedUsername?: string
  connectedFirstName?: string
  lastSyncAt?: string
}

interface ConnectedUser {
  id: string
  username?: string
  firstName?: string
  lastName?: string
  phone?: string
}

type Step = "idle" | "enter_phone" | "enter_code" | "enter_2fa" | "connected"

// Telegram sign-in can take well over 30 seconds on a slow connection.
const CONNECT_TIMEOUT_MS = 120_000

const formatDuration = (totalSeconds: number) => {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

const fetchWithTimeout = async (input: RequestInfo | URL, init?: RequestInit, timeoutMs = 15000) => {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchWithCsrf(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timeoutId)
  }
}

const fetchTelegramStatus = async () => {
  const res = await fetchWithCsrf("/api/integrations/telegram/status")
  const body = await res.json().catch(() => ({}))
  return { res, body }
}

const resolveErrorMessage = (err: unknown, fallback: string) => {
  const maybeError = err as { name?: string; message?: string }
  if (maybeError?.name === "AbortError") {
    return "So'rov vaqti tugadi. Qayta urinib ko'ring."
  }
  if (err instanceof Error) return err.message
  return fallback
}

const TelegramSettings = ({ workspaceId }: { workspaceId?: string }) => {
  const { confirmAsync } = useConfirmDialog()
  const [account, setAccount] = useState<TelegramAccount | null>(null)
  const [telegramSession, setTelegramSession] = useState<TelegramSessionInfo | null>(null)
  const [connectedUser, setConnectedUser] = useState<ConnectedUser | null>(null)
  const [isOnline, setIsOnline] = useState(false)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [connectBlockReason, setConnectBlockReason] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [suppressRealtimeWarningUntil, setSuppressRealtimeWarningUntil] = useState<number | null>(null)

  const [step, setStep] = useState<Step>("idle")
  const [channelAccountId, setChannelAccountId] = useState<string | null>(null)

  const [phone, setPhone] = useState("")
  const name = "Telegram Account"
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [waitSeconds, setWaitSeconds] = useState<number | null>(null)
  // Maydon faqat o'z qadamida ko'rinadi: ulangandan keyin raqam holatda qoladi, lekin u saqlangan
  useUnsavedChanges(
    Boolean((step === "idle" && phone.trim()) || (step === "enter_code" && code.trim()) || (step === "enter_2fa" && password))
  )
  // Muddat tugaganda quyidagi taymer qiymatni null qiladi
  const isRealtimeWarningSuppressed = suppressRealtimeWarningUntil !== null

  // Workspace almashsa, eski akkaunt yoki xato emas, yana yuklanish ko'rinadi
  const [prevWorkspaceId, setPrevWorkspaceId] = useState(workspaceId)
  if (prevWorkspaceId !== workspaceId) {
    setPrevWorkspaceId(workspaceId)
    setLoading(true)
    setError(null)
  }

  const fetchStatus = useCallback(() =>
    fetchTelegramStatus().then(({ res, body }) => {
      if (!res.ok) {
        throw new Error(body.error || "Status yuklashda xatolik")
      }
      setConnectBlockReason(body.connectBlockReason ?? null)
      if (!body.account) {
        setAccount(null)
        setTelegramSession(null)
        setConnectedUser(null)
        setIsOnline(false)
        setConnectionError(null)
        setInfoMessage(null)
        setStep("idle")
      } else {
        const isReportedConnected = body.account?.status === "connected" || body.account?.status === "active"

        setAccount(body.account || null)
        setTelegramSession(body.telegramSession || null)
        setConnectedUser((current) => {
          if (body.connectedUser) return body.connectedUser
          if (isReportedConnected && current) return current
          return null
        })
        setIsOnline(Boolean(body.isOnline))
        setConnectionError(body.connectionError ?? null)

        if (isReportedConnected) {
          setInfoMessage(null)
          setStep("connected")
        } else if (body.account?.status === "pending_2fa") {
          setStep("enter_2fa")
          setChannelAccountId(body.account?.id)
        } else if (body.account?.status === "pending_code") {
          setStep("enter_code")
          setChannelAccountId(body.account?.id)
        } else {
          setStep("idle")
        }
      }
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    }).finally(() => {
      setLoading(false)
    }), [])

  const loadStatus = useCallback(async () => {
    if (!workspaceId) return

    setError(null)
    setLoading(true)
    await fetchStatus()
  }, [workspaceId, fetchStatus])

  const handleSessionTerminated = useCallback((accountId?: string | null) => {
    setAccount(null)
    setTelegramSession(null)
    setConnectedUser(null)
    setIsOnline(false)
    setConnectionError(null)
    setStep("idle")
    setChannelAccountId(null)
    const resolvedAccountId = accountId ?? channelAccountId ?? account?.id ?? "active"
    showSessionNotification({
      key: `telegram-session-terminated:${resolvedAccountId}`,
      type: "error",
      title: "Telegram uzildi",
      description: "Telegram sessiyasi bekor bo'ldi. Qayta ulash uchun telefon raqamingizni kiriting.",
    })
  }, [account?.id, channelAccountId])

  usePusher({
    workspaceId: workspaceId || null,
    enabled: !!workspaceId,
    scopes: ["inbox"],
  })

  useEffect(() => {
    if (!workspaceId) return

    const handlePusherEvent = (event: CustomEvent<{ channelAccountId: string; reason: string }>) => {
      const currentAccountId = channelAccountId ?? account?.id ?? null
      if (!event.detail?.channelAccountId || !currentAccountId) return
      if (event.detail.channelAccountId !== currentAccountId) return
      // Whatever the reason, the server has already disconnected the account.
      handleSessionTerminated(event.detail.channelAccountId)
    }

    window.addEventListener("telegram.session_terminated" as never, handlePusherEvent as EventListener)
    return () => {
      window.removeEventListener("telegram.session_terminated" as never, handlePusherEvent as EventListener)
    }
  }, [workspaceId, handleSessionTerminated, channelAccountId, account?.id])

  useEffect(() => {
    if (workspaceId) void fetchStatus()
  }, [workspaceId, fetchStatus])

  useEffect(() => {
    if (!waitSeconds || waitSeconds <= 0) return
    const interval = setInterval(() => {
      setWaitSeconds((current) => (current && current > 1 ? current - 1 : null))
    }, 1000)
    return () => clearInterval(interval)
  }, [waitSeconds])

  useEffect(() => {
    if (!suppressRealtimeWarningUntil) return
    const timeoutId = setTimeout(() => {
      setSuppressRealtimeWarningUntil(null)
      void loadStatus()
    }, suppressRealtimeWarningUntil - Date.now())
    return () => clearTimeout(timeoutId)
  }, [suppressRealtimeWarningUntil, loadStatus])

  const handleSendCode = async () => {
    if (connecting || waitSeconds) return
    if (!phone.trim()) {
      setError("Telefon raqamini kiriting")
      return
    }
    setConnecting(true)
    setError(null)
    setConnectionError(null)
    setInfoMessage(null)
    setWaitSeconds(null)
    try {
      const res = await fetchWithTimeout("/api/integrations/telegram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "send_code",
          phone: phone.trim(),
          name: name.trim() || "Telegram Account",
        }),
      }, CONNECT_TIMEOUT_MS)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        const wait = typeof body.waitSeconds === "number" && body.waitSeconds > 0 ? body.waitSeconds : null
        if (wait) {
          setWaitSeconds(wait)
        }
        const message = wait
          ? `Telegram limit. ${formatDuration(wait)} kuting.`
          : body.error || "Kod yuborishda xatolik"
        throw new Error(message)
      }

      setChannelAccountId(body.channelAccountId)
      setInfoMessage(typeof body.message === "string" ? body.message : null)
      if (body.step === "connected") {
        setSuppressRealtimeWarningUntil(Date.now() + 15000)
        clearSessionNotification(`telegram-session-terminated:${body.channelAccountId}`)
        setStep("connected")
        await loadStatus()
      } else {
        setStep("enter_code")
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "Kod yuborishda xatolik"))
    } finally {
      setConnecting(false)
    }
  }

  const handleVerifyCode = async () => {
    if (connecting) return
    if (!code.trim() || !channelAccountId) {
      setError("Kodni kiriting")
      return
    }
    setConnecting(true)
    setError(null)
    try {
      const res = await fetchWithTimeout("/api/integrations/telegram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "verify_code",
          channelAccountId,
          code: code.trim(),
        }),
      }, CONNECT_TIMEOUT_MS)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (body.reset) {
          setStep("idle")
          setChannelAccountId(null)
          setCode("")
          setPassword("")
        }
        throw new Error(body.error || "Kodni tekshirishda xatolik")
      }

      if (body.step === "need_2fa") {
        setInfoMessage(typeof body.message === "string" ? body.message : infoMessage)
        setStep("enter_2fa")
      } else if (body.step === "connected") {
        setSuppressRealtimeWarningUntil(Date.now() + 15000)
        setAccount((current) =>
          current
            ? { ...current, status: "active" }
            : {
                id: channelAccountId,
                name: name.trim() || "Telegram Account",
                status: "active",
                createdAt: new Date().toISOString(),
              }
        )
        setConnectedUser((current) => body.user ?? current)
        setTelegramSession((current) =>
          current
            ? {
                ...current,
                status: "connected",
                connectedUsername: body.user?.username ?? current.connectedUsername,
                connectedFirstName: body.user?.firstName ?? current.connectedFirstName,
              }
            : current
        )
        setIsOnline(true)
        setConnectionError(null)
        clearSessionNotification(`telegram-session-terminated:${channelAccountId}`)
        setInfoMessage(null)
        setStep("connected")
        await loadStatus()
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "Kodni tekshirishda xatolik"))
    } finally {
      setConnecting(false)
    }
  }

  const handleVerify2FA = async () => {
    if (connecting) return
    if (!password || !channelAccountId) {
      setError("Parolni kiriting")
      return
    }
    setConnecting(true)
    setError(null)
    try {
      const res = await fetchWithTimeout("/api/integrations/telegram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "verify_2fa",
          channelAccountId,
          password,
        }),
      }, CONNECT_TIMEOUT_MS)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (body.reset) {
          setStep("idle")
          setChannelAccountId(null)
          setCode("")
          setPassword("")
        }
        throw new Error(body.error || "2FA xatolik")
      }

      if (body.step === "connected") {
        setSuppressRealtimeWarningUntil(Date.now() + 15000)
        setAccount((current) =>
          current
            ? { ...current, status: "active" }
            : {
                id: channelAccountId,
                name: name.trim() || "Telegram Account",
                status: "active",
                createdAt: new Date().toISOString(),
              }
        )
        setConnectedUser((current) => body.user ?? current)
        setTelegramSession((current) =>
          current
            ? {
                ...current,
                status: "connected",
                connectedUsername: body.user?.username ?? current.connectedUsername,
                connectedFirstName: body.user?.firstName ?? current.connectedFirstName,
              }
            : current
        )
        setIsOnline(true)
        setConnectionError(null)
        clearSessionNotification(`telegram-session-terminated:${channelAccountId}`)
        setInfoMessage(null)
        setStep("connected")
        await loadStatus()
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "2FA xatolik"))
    } finally {
      setConnecting(false)
    }
  }

  const handleCancel = async () => {
    if (connecting) return
    setConnecting(true)
    setError(null)
    setInfoMessage(null)
    try {
      const res = await fetchWithTimeout("/api/integrations/telegram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "cancel", channelAccountId }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || "Bekor qilishda xatolik")
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "Bekor qilishda xatolik"))
    } finally {
      setStep("idle")
      setChannelAccountId(null)
      setCode("")
      setPassword("")
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    const confirmed = await confirmAsync({
      title: "Telegram akkauntni uzish",
      message: "Telegram akkauntni uzmoqchimisiz?",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetchWithTimeout("/api/integrations/telegram/status", { method: "DELETE" }, CONNECT_TIMEOUT_MS)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Uzishda xatolik")
      setAccount(null)
      setTelegramSession(null)
      setConnectedUser(null)
      setIsOnline(false)
      setConnectionError(null)
      setStep("idle")
      setPhone("")
      setCode("")
      setPassword("")
      setChannelAccountId(null)
      setWaitSeconds(null)
      setInfoMessage(typeof body.message === "string" ? body.message : null)
      setSuppressRealtimeWarningUntil(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Uzishda xatolik")
    } finally {
      setDeleting(false)
    }
  }

  const isConnected = step === "connected" && account
  const showAction = !loading && !isConnected && step === "idle"
  const telegramDescription = isConnected
    ? (connectedUser?.phone || connectedUser?.firstName || account?.name || '')
    : 'Shaxsiy hisob'
  const username = isConnected && (connectedUser?.username ?? telegramSession?.connectedUsername)
  const telegramStatusSubtitle = username ? `@${username}` : undefined
  // Right after a login the client needs a few seconds to start, so problems are not shown yet.
  const footerNote = isRealtimeWarningSuppressed
    ? undefined
    : connectionError ?? (isConnected && !isOnline ? 'Real-time ulanish muvaffaqiyatsiz.' : undefined)

  return (
    <TelegramCard
      icon={<Send className="h-4 w-4 text-white" />}
      title="Telegram"
      description={telegramDescription}
      statusSubtitle={telegramStatusSubtitle}
      status={isConnected && (isOnline || isRealtimeWarningSuppressed) ? "online" : "offline"}
      loading={loading}
      onDisconnect={isConnected ? handleDisconnect : undefined}
      onAction={step === "idle" ? undefined : (showAction ? handleSendCode : undefined)}
      actionLabel={
        waitSeconds !== null && waitSeconds > 0
          ? `Qayta urinish ${formatDuration(waitSeconds)}`
          : "Ulash"
      }
      actionDisabled={connecting || (waitSeconds !== null && waitSeconds > 0)}
      disconnectDisabled={deleting}
      footerNote={footerNote}
    >
      <>
          {error && (
            <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
              {error}
            </div>
          )}

          {infoMessage && (
            <div className="rounded bg-primary/10 px-2 py-1 text-xs text-primary">
              {infoMessage}
            </div>
          )}

          {!loading && !isConnected && step === "enter_2fa" && (
            <div className="space-y-2">
              <p className="text-xs text-amber-600 dark:text-amber-400">2FA parol</p>
              <div className="flex rounded-md border border-input bg-neutral-50 dark:bg-neutral-950 shadow-xs overflow-hidden focus-within:ring-[3px] focus-within:ring-ring/50 focus-within:border-ring">
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleVerify2FA() } }}
                  placeholder="Parol"
                  className="h-8 text-sm rounded-none border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 flex-1 min-w-0"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 rounded-none border-l border-input text-neutral-500 dark:text-neutral-400 hover:text-destructive hover:bg-destructive/10"
                  onClick={() => void handleCancel()}
                  disabled={connecting}
                  aria-label="Bekor qilish"
                >
                  <X className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  className="h-8 w-8 shrink-0 rounded-none"
                  onClick={() => void handleVerify2FA()}
                  disabled={connecting}
                  aria-label="Tasdiqlash"
                >
                  {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          )}

          {!loading && !isConnected && step === "enter_code" && (
            <div className="space-y-2">
              <div className="flex rounded-md border border-input bg-neutral-50 dark:bg-neutral-950 shadow-xs overflow-hidden focus-within:ring-[3px] focus-within:ring-ring/50 focus-within:border-ring">
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleVerifyCode() } }}
                  placeholder={phone ? `${phone} uchun tasdiqlash kodi` : "Tasdiqlash kodi"}
                  maxLength={10}
                  className="h-8 text-sm rounded-none border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 flex-1 min-w-0"
                />
                <Button
                  type="button"
                  size="icon"
                  className="h-8 w-8 shrink-0 bg-red-500 rounded-none border-l border-input text-white hover:text-white hover:bg-red-600"
                  onClick={() => void handleCancel()}
                  disabled={connecting}
                  aria-label="Bekor qilish"
                >
                  <X className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  className="h-8 w-8 shrink-0 rounded-none"
                  onClick={() => void handleVerifyCode()}
                  disabled={connecting}
                  aria-label="Tasdiqlash"
                >
                  {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          )}

          {!loading && !isConnected && step === "idle" && connectBlockReason && (
            <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">{connectBlockReason}</p>
          )}

          {!loading && !isConnected && step === "idle" && !connectBlockReason && (
            <div className="flex gap-2 items-center">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleSendCode() } }}
                placeholder="+998901234567"
                className="h-8 text-sm bg-neutral-50 dark:bg-neutral-950 flex-1 min-w-0"
              />
              <Button
                size="sm"
                onClick={() => void handleSendCode()}
                disabled={connecting || (waitSeconds !== null && waitSeconds > 0)}
                className="h-8 shrink-0 bg-linear-to-r from-primary to-primary/80"
              >
                {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {waitSeconds !== null && waitSeconds > 0 ? `Qayta ${formatDuration(waitSeconds)}` : "Ulash"}
              </Button>
            </div>
          )}
      </>
    </TelegramCard>
  )
}

export default TelegramSettings
