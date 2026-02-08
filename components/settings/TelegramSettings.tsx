"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { Loader2, Phone, Key, Send, Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TelegramCard } from "@/components/ui/integration-card"
import { usePusher } from "@/lib/client/use-pusher"
import { toast } from "sonner"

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
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timeoutId)
  }
}

const fetchTelegramStatus = async () => {
  const res = await fetch("/api/integrations/telegram/status")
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
  const [account, setAccount] = useState<TelegramAccount | null>(null)
  const [telegramSession, setTelegramSession] = useState<TelegramSessionInfo | null>(null)
  const [connectedUser, setConnectedUser] = useState<ConnectedUser | null>(null)
  const [isOnline, setIsOnline] = useState(false)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [step, setStep] = useState<Step>("idle")
  const [channelAccountId, setChannelAccountId] = useState<string | null>(null)

  const [phone, setPhone] = useState("")
  const [name, setName] = useState("Telegram Account")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [waitSeconds, setWaitSeconds] = useState<number | null>(null)

  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hasRetriedRealtimeRef = useRef(false)

  const handleSessionTerminated = useCallback(() => {
    setAccount(null)
    setTelegramSession(null)
    setConnectedUser(null)
    setIsOnline(false)
    setStep("idle")
    setChannelAccountId(null)
    toast.error("Telegram uzildi", {
      description: "Telegram sessiyasi telefoningizdan o'chirildi. Qayta ulash uchun telefon raqamingizni kiriting.",
    })
  }, [])

  usePusher({
    workspaceId: workspaceId || null,
    enabled: !!workspaceId,
  })

  useEffect(() => {
    if (!workspaceId) return

    const handlePusherEvent = (event: CustomEvent<{ channelAccountId: string; reason: string }>) => {
      if (event.detail?.reason === "session_revoked") {
        handleSessionTerminated()
      }
    }

    const handleCodeSent = (event: CustomEvent<{ channelAccountId: string; phone?: string }>) => {
      if (!event.detail?.channelAccountId) return
      setChannelAccountId(event.detail.channelAccountId)
      if (event.detail.phone) {
        setPhone(event.detail.phone)
      }
      setStep("enter_code")
      setError(null)
    }

    window.addEventListener("telegram.session_terminated" as never, handlePusherEvent as EventListener)
    window.addEventListener("telegram.auth_code_sent" as never, handleCodeSent as EventListener)
    return () => {
      window.removeEventListener("telegram.session_terminated" as never, handlePusherEvent as EventListener)
      window.removeEventListener("telegram.auth_code_sent" as never, handleCodeSent as EventListener)
    }
  }, [workspaceId, handleSessionTerminated])

  useEffect(() => {
    hasRetriedRealtimeRef.current = false
    void loadStatus(false)
  }, [workspaceId])

  useEffect(() => {
    if (!waitSeconds || waitSeconds <= 0) return
    const interval = setInterval(() => {
      setWaitSeconds((current) => (current && current > 1 ? current - 1 : null))
    }, 1000)
    return () => clearInterval(interval)
  }, [waitSeconds])

  const loadStatus = useCallback(async (isRetry = false) => {
    if (!isRetry) {
      setError(null)
      setLoading(true)
    }
    try {
      const { res, body } = await fetchTelegramStatus()
      if (res.status === 404) {
        setAccount(null)
        setTelegramSession(null)
        setConnectedUser(null)
        setIsOnline(false)
        setConnectionError(null)
        setStep("idle")
        if (retryTimeoutRef.current) {
          clearTimeout(retryTimeoutRef.current)
          retryTimeoutRef.current = null
        }
      } else if (!res.ok) {
        throw new Error(body.error || "Status yuklashda xatolik")
      } else {
        setAccount(body.account || null)
        setTelegramSession(body.telegramSession || null)
        setConnectedUser(body.connectedUser || null)
        setIsOnline(body.isOnline || false)
        setConnectionError(body.connectionError ?? null)

        if (body.account?.status === "connected" || body.account?.status === "active") {
          setStep("connected")
          const needsRealtime = !body.connectedUser || !body.isOnline
          if (needsRealtime && !hasRetriedRealtimeRef.current) {
            hasRetriedRealtimeRef.current = true
            if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current)
            retryTimeoutRef.current = setTimeout(() => {
              retryTimeoutRef.current = null
              void loadStatus(true)
            }, 2500)
          } else if (retryTimeoutRef.current) {
            clearTimeout(retryTimeoutRef.current)
            retryTimeoutRef.current = null
          }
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    } finally {
      if (!isRetry) setLoading(false)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current)
        retryTimeoutRef.current = null
      }
    }
  }, [])

  const handleSendCode = async () => {
    if (!phone.trim()) {
      setError("Telefon raqamini kiriting")
      return
    }
    setConnecting(true)
    setError(null)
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
      }, 30000)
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
      setStep("enter_code")
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        try {
          const { res: statusRes, body: statusBody } = await fetchTelegramStatus()
          if (statusRes.ok && statusBody.account?.status === "pending_code") {
            setChannelAccountId(statusBody.account.id)
            setStep("enter_code")
            setError("Kod yuborilgan bo'lishi mumkin. SMS kodni kiriting.")
            return
          }
          if (statusRes.ok && statusBody.account?.status === "pending_2fa") {
            setChannelAccountId(statusBody.account.id)
            setStep("enter_2fa")
            setError("2FA parolini kiriting.")
            return
          }
        } catch {
          // ignore and fallback to generic error
        }
      }
      setError(resolveErrorMessage(err, "Kod yuborishda xatolik"))
    } finally {
      setConnecting(false)
    }
  }

  const handleVerifyCode = async () => {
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
      }, 30000)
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
        setStep("enter_2fa")
      } else if (body.step === "connected") {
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
    if (!password.trim() || !channelAccountId) {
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
          password: password.trim(),
        }),
      }, 30000)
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
        setStep("connected")
        await loadStatus()
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "2FA xatolik"))
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    if (!confirm("Telegram akkauntni uzmoqchimisiz?")) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch("/api/integrations/telegram/status", { method: "DELETE" })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || "Uzishda xatolik")
      }
      setAccount(null)
      setTelegramSession(null)
      setConnectedUser(null)
      setIsOnline(false)
      setStep("idle")
      setPhone("")
      setCode("")
      setPassword("")
      setChannelAccountId(null)
      setWaitSeconds(null)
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
  const footerNote = isConnected && (connectionError || (!isOnline && 'Real-time ulanish muvaffaqiyatsiz.'))
    ? (connectionError || 'Real-time ulanish muvaffaqiyatsiz.')
    : undefined

  return (
    <TelegramCard
      icon={<Send className="h-4 w-4 text-white" />}
      title="Telegram"
      description={telegramDescription}
      statusSubtitle={telegramStatusSubtitle}
      status={isConnected ? (isOnline ? "online" : "offline") : "offline"}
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
      children={
        <>
          {error && (
            <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
              {error}
            </div>
          )}

          {!loading && !isConnected && step === "enter_2fa" && (
            <div className="space-y-2">
              <p className="text-xs text-amber-600 dark:text-amber-400">2FA parol</p>
              <div className="flex rounded-md border border-input bg-background shadow-xs overflow-hidden focus-within:ring-[3px] focus-within:ring-ring/50 focus-within:border-ring">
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
                  className="h-8 w-8 shrink-0 rounded-none border-l border-input text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  onClick={() => { setStep("idle"); setPassword("") }}
                  aria-label="Bekor qilish"
                >
                  <X className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  className="h-8 w-8 shrink-0 rounded-none bg-primary text-primary-foreground hover:bg-primary/90"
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
              <div className="flex rounded-md border border-input bg-background shadow-xs overflow-hidden focus-within:ring-[3px] focus-within:ring-ring/50 focus-within:border-ring">
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleVerifyCode() } }}
                  placeholder={`Kod ${phone} ga yuborildi`}
                  maxLength={10}
                  className="h-8 text-sm rounded-none border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 flex-1 min-w-0"
                />
                <Button
                  type="button"
                  size="icon"
                  className="h-8 w-8 shrink-0 bg-red-500 rounded-none border-l border-input text-white hover:text-white hover:bg-red-600"
                  onClick={() => { setStep("idle"); setCode("") }}
                  aria-label="Bekor qilish"
                >
                  <X className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  className="h-8 w-8 shrink-0 rounded-none bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => void handleVerifyCode()}
                  disabled={connecting}
                  aria-label="Tasdiqlash"
                >
                  {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          )}

          {!loading && !isConnected && step === "idle" && (
            <div className="flex gap-2 items-center">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleSendCode() } }}
                placeholder="+998901234567"
                className="h-8 text-sm bg-background flex-1 min-w-0"
              />
              <Button
                size="sm"
                onClick={() => void handleSendCode()}
                disabled={connecting || (waitSeconds !== null && waitSeconds > 0)}
                className="h-8 shrink-0 bg-linear-to-r from-blue-500 to-blue-600"
              >
                {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {waitSeconds !== null && waitSeconds > 0 ? `Qayta ${formatDuration(waitSeconds)}` : "Ulash"}
              </Button>
            </div>
          )}
        </>
      }
    />
  )
}

export default TelegramSettings
