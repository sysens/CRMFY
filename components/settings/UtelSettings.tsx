"use client"

import { useCallback, useEffect, useState } from "react"
import { CheckCircle2, Key, Loader2, PhoneCall, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { IntegrationCard } from "@/components/ui/integration-card"
import { UtelExtensionMappings } from "@/components/settings/UtelExtensionMappings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { fetchWithNetworkError } from "@/lib/client/error-handling"

type UtelStatus = {
  id: string
  channelAccountId: string
  subdomain: string
  domain: string
  apiBaseUrl: string
  email: string
  status: string
  webhookUrlConfigured: boolean
  configuredEvents: string[]
  defaultExtension: string | null
  lastSyncAt: string | null
  lastError: string | null
  tokenObtainedAt: string | null
  createdAt: string
  channel: {
    id: string
    name: string
    status: string
    createdAt: string
  }
  availableEvents: string[]
}

type CardStatus = "online" | "offline"

const readJsonSafe = async (res: Response) => {
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export function UtelSettings() {
  const { confirmAsync } = useConfirmDialog()
  const [status, setStatus] = useState<UtelStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [disconnecting, setDisconnecting] = useState(false)
  const [configuringWebhook, setConfiguringWebhook] = useState(false)
  const [syncingHistory, setSyncingHistory] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)

  const [subdomain, setSubdomain] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [defaultExtension, setDefaultExtension] = useState("")

  const resolveCardStatus = (s: string): CardStatus =>
    s === "connected" || s === "active" ? "online" : "offline"

  const resolveStatusText = (s: string): string => {
    if (s === "connected") return "Ulangan"
    if (s === "disconnected") return "Uzilgan"
    if (s === "error") return "Xato"
    return s || "Noma'lum"
  }

  const loadStatus = useCallback(async () => {
    if (isAdmin === false) {
      setLoading(false)
      setRefreshing(false)
      return
    }
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetchWithNetworkError("/api/utel/account", { credentials: "include" })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Status yuklashda xatolik")
      }
      setStatus(body.data ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [isAdmin])

  useEffect(() => {
    if (isAdmin === null) return
    void loadStatus()
  }, [isAdmin, loadStatus])

  useEffect(() => {
    const loadMe = async () => {
      try {
        const res = await fetchWithNetworkError("/api/me", { credentials: "include" })
        const body = await readJsonSafe(res)
        // Utel route'lari faqat workspace admin roliga ochiq, platforma isAdmin bayrog'iga emas
        setIsAdmin(res.ok && body?.membership?.role === "admin")
      } catch {
        setIsAdmin(false)
      }
    }
    void loadMe()
  }, [])

  const handleTest = async () => {
    if (!subdomain.trim() || !email.trim() || !password.trim()) {
      setTestResult({ ok: false, message: "Subdomain, email va parolni kiriting" })
      return
    }
    setTesting(true)
    setError(null)
    setTestResult(null)
    try {
      const res = await fetchWithCsrf("/api/utel/account/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomain: subdomain.trim(),
          email: email.trim(),
          password,
        }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok || !body.ok) {
        throw new Error(body.error || "Test muvaffaqiyatsiz")
      }
      setTestResult({
        ok: true,
        message: `Muvaffaqiyatli! Domain: ${body.data?.domain}, API: ${body.data?.apiBaseUrl}`,
      })
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "Test xatosi",
      })
    } finally {
      setTesting(false)
    }
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subdomain.trim() || !email.trim() || !password.trim()) {
      setError("Barcha maydonlarni to'ldiring")
      return
    }
    setConnecting(true)
    setError(null)
    setTestResult(null)
    try {
      const res = await fetchWithCsrf("/api/utel/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomain: subdomain.trim(),
          email: email.trim(),
          password,
          defaultExtension: defaultExtension.trim() || undefined,
        }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Ulanishda xatolik")
      }
      // Reset form
      setSubdomain("")
      setEmail("")
      setPassword("")
      setDefaultExtension("")
      setTestResult(null)
      await loadStatus()
      setDialogOpen(false)
      if (body.data?.warning) {
        setError(`Ulandi, lekin: ${body.data.warning}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ulanishda xatolik")
    } finally {
      setConnecting(false)
    }
  }

  const handleConfigureWebhook = async () => {
    setConfiguringWebhook(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/utel/account/configure-webhook", { method: "POST" })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Webhook sozlashda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Webhook sozlashda xatolik")
    } finally {
      setConfiguringWebhook(false)
    }
  }

  const handleSyncHistory = async () => {
    setSyncingHistory(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/utel/account/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pagesLimit: 10 }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Qo'ng'iroqlar tarixini sync qilishda xatolik")
      }
      const { processed = 0, skipped = 0, hasMore = false } = body.data ?? {}
      toast.success(
        `Tarix sync qilindi: ${processed} ta qo'ng'iroq saqlandi${skipped > 0 ? `, ${skipped} tasi o'tkazib yuborildi` : ""}.`,
        hasMore ? { description: "Faqat eng yangi qo'ng'iroqlar olindi, undan eskilari yuklanmadi." } : undefined,
      )
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Qo'ng'iroqlar tarixini sync qilishda xatolik")
    } finally {
      setSyncingHistory(false)
    }
  }

  const handleDisconnect = async () => {
    const confirmed = await confirmAsync({
      title: "Utel akkauntni uzish",
      message: "Utel telefoniyangizni uzmoqchimisiz? Yangi qo'ng'iroqlar olinmaydi.",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDisconnecting(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/utel/account", { method: "DELETE" })
      if (!res.ok) {
        const body = await readJsonSafe(res)
        throw new Error(body.error || "Uzishda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Uzishda xatolik")
    } finally {
      setDisconnecting(false)
    }
  }

  if (isAdmin === false) {
    return null
  }

  const cardStatus = status ? resolveCardStatus(status.status) : "offline"
  const linked = status !== null && status.status !== "disconnected"

  const openConnectDialog = () => {
    // Bo'sh qoldirilgan extension serverda o'chadi, shuning uchun saqlangan qiymatlar oldindan to'ldiriladi
    if (status) {
      setSubdomain(status.subdomain)
      setEmail(status.email)
      setDefaultExtension(status.defaultExtension ?? "")
    }
    setDialogOpen(true)
  }

  const handleDialogOpenChange = (open: boolean) => {
    setDialogOpen(open)
    if (!open) {
      setTestResult(null)
      setError(null)
    }
  }

  const cardTitle = "Utel"
  const cardDescription = status
    ? `${status.subdomain}.utel.uz`
    : "IP telefoniya (Utel)"

  return (
    <>
      <IntegrationCard
        icon={<PhoneCall className="h-4 w-4 text-white" />}
        title={cardTitle}
        description={cardDescription}
        status={cardStatus}
        statusSubtitle={status?.email}
        gradientClass="from-sky-500 to-blue-600"
        loading={loading || refreshing}
        onAction={cardStatus === "offline" ? openConnectDialog : undefined}
        actionLabel={status ? "Qayta ulash" : "Ulash"}
        actionDisabled={connecting || loading}
        onManage={status ? () => void loadStatus() : undefined}
        manageLabel="Yangilash"
        onDisconnect={linked ? () => void handleDisconnect() : undefined}
        disconnectDisabled={disconnecting}
        footerNote={
          status
            ? `${resolveStatusText(status.status)} · ${status.webhookUrlConfigured ? "Webhook sozlangan" : "Webhook yo'q"}`
            : undefined
        }
      >
        {error ? (
          <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
            {error}
          </div>
        ) : null}
        {status?.lastError ? (
          <div className="rounded bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
            Oxirgi xato: {status.lastError}
          </div>
        ) : null}
        {linked && !status?.webhookUrlConfigured ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => void handleConfigureWebhook()}
            disabled={configuringWebhook}
          >
            {configuringWebhook ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Webhook sozlash
          </Button>
        ) : null}
        {cardStatus === "online" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => void handleSyncHistory()}
            disabled={syncingHistory}
          >
            {syncingHistory ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Qo'ng'iroqlar tarixini sync qilish
          </Button>
        ) : null}
        <UtelExtensionMappings enabled={linked} />
      </IntegrationCard>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PhoneCall className="h-5 w-5 text-sky-500" />
              Utel telefoniyani ulash
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleConnect} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="utel-subdomain">Subdomain</Label>
              <Input
                id="utel-subdomain"
                placeholder="utc1234"
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))}
                required
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Utel paneldagi server nomi (.utel.uz dan oldingi qism). Masalan: <code>utc1234</code> yoki <code>cc999</code>
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="utel-email">Email</Label>
              <Input
                id="utel-email"
                type="email"
                placeholder="admin@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="utel-password">Parol</Label>
              <div className="relative">
                <Key className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <Input
                  id="utel-password"
                  type="password"
                  className="pl-9"
                  placeholder="Utel parolingiz"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="utel-extension">Default extension (ixtiyoriy)</Label>
              <Input
                id="utel-extension"
                placeholder="100"
                value={defaultExtension}
                onChange={(e) => setDefaultExtension(e.target.value)}
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Operatori topilmagan kiruvchi qo'ng'iroq shu extension'ga biriktirilgan xodimga tushadi. Bo'sh
                bo'lsa, u mas'ulsiz qoladi.
              </p>
            </div>

            {testResult ? (
              <div
                className={`flex items-start gap-2 rounded p-3 text-xs ${
                  testResult.ok
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "bg-destructive/10 text-destructive"
                }`}
              >
                {testResult.ok ? <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" /> : null}
                <span>{testResult.message}</span>
              </div>
            ) : null}

            {error ? (
              <div className="rounded bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>
            ) : null}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleDialogOpenChange(false)}
                disabled={connecting}
              >
                Bekor qilish
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleTest}
                disabled={testing || connecting}
              >
                {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                Test qilish
              </Button>
              <Button type="submit" disabled={connecting}>
                {connecting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Ulash
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
