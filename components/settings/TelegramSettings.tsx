"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { Loader2, Phone, Key, CheckCircle, Trash2, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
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

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border bg-card p-6 transition-all hover:shadow-lg hover:shadow-blue-500/5 dark:hover:shadow-blue-500/10">
      <div className="absolute inset-0 bg-linear-to-br from-blue-500/5 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
      
      <div className="relative space-y-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-linear-to-br from-blue-500 to-blue-600 shadow-lg shadow-blue-500/20">
              <Send className="h-6 w-6 text-white" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">Telegram</h3>
              <p className="text-sm text-muted-foreground">Shaxsiy hisob</p>
            </div>
          </div>
          
          {isConnected && (
            <div className="flex items-center gap-2">
              <span className={cn(
                "h-2 w-2 rounded-full",
                isOnline ? "bg-green-500 animate-pulse" : "bg-amber-500"
              )} />
              <span className="text-xs text-muted-foreground">
                {isOnline ? "Online" : "Offline"}
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Yuklanmoqda...</span>
          </div>
        ) : isConnected ? (
          <div className="space-y-4">
            {isOnline && connectedUser ? (
              <div className="flex items-center gap-3 rounded-xl bg-green-500/10 p-4">
                <CheckCircle className="h-5 w-5 text-green-500" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-foreground truncate">
                    {connectedUser.firstName || connectedUser.username || account.name}
                  </p>
                  {connectedUser.username && (
                    <p className="text-sm text-muted-foreground">
                      @{connectedUser.username}
                    </p>
                  )}
                  {connectedUser.phone && (
                    <p className="text-xs text-muted-foreground mt-1">{connectedUser.phone}</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-xl bg-amber-500/10 p-4">
                <CheckCircle className="h-5 w-5 text-amber-500" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-foreground truncate">
                    {account.name}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Real-time ma'lumotlar olinmadi
                  </p>
                </div>
              </div>
            )}

            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleDisconnect()}
              disabled={deleting}
              className="w-full text-destructive hover:text-destructive hover:bg-destructive/10"
            >
              {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Uzish
            </Button>
          </div>
        ) : step === "enter_2fa" ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2">
              <Key className="h-4 w-4 text-amber-500" />
              <span className="text-sm text-amber-600 dark:text-amber-400">2FA parol talab qilinmoqda</span>
            </div>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void handleVerify2FA()
                }
              }}
              placeholder="2FA parolingiz"
              className="bg-background"
            />
            <div className="flex gap-2">
              <Button onClick={() => void handleVerify2FA()} disabled={connecting} className="flex-1">
                {connecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Tasdiqlash
              </Button>
              <Button variant="outline" onClick={() => { setStep("idle"); setPassword("") }}>
                Bekor
              </Button>
            </div>
          </div>
        ) : step === "enter_code" ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-lg bg-blue-500/10 px-3 py-2">
              <Phone className="h-4 w-4 text-blue-500" />
              <span className="text-sm text-blue-600 dark:text-blue-400">Kod {phone} ga yuborildi</span>
            </div>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void handleVerifyCode()
                }
              }}
              placeholder="SMS kod"
              maxLength={10}
              className="bg-background"
            />
            <div className="flex gap-2">
              <Button onClick={() => void handleVerifyCode()} disabled={connecting} className="flex-1">
                {connecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Tasdiqlash
              </Button>
              <Button variant="outline" onClick={() => { setStep("idle"); setCode("") }}>
                Bekor
              </Button>
            </div>
          </div>
          ) : (
            <div className="space-y-4">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    void handleSendCode()
                  }
                }}
                placeholder="+998901234567"
                className="bg-background"
              />
              <Button 
                onClick={() => void handleSendCode()} 
                disabled={connecting || (waitSeconds !== null && waitSeconds > 0)}
                className="w-full bg-linear-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700"
              >
                {connecting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Phone className="mr-2 h-4 w-4" />
                )}
                {waitSeconds !== null && waitSeconds > 0
                  ? `Qayta urinish ${formatDuration(waitSeconds)}`
                  : "Ulash"}
              </Button>
            </div>
          )}
      </div>
    </div>
  )
}

export default TelegramSettings
