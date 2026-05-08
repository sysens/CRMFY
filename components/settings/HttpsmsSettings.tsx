"use client"

import { useCallback, useEffect, useState } from "react"
import { Key, Loader2, MessageSquareText } from "lucide-react"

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
import { Switch } from "@/components/ui/switch"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { IntegrationCard } from "@/components/ui/integration-card"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

type HttpsmsAccount = {
  id: string
  name: string
  phoneNumber: string | null
  status: string
  encrypted: boolean
}

type HttpsmsStatus = "online" | "offline"

const readJsonSafe = async (res: Response) => {
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export function HttpsmsSettings() {
  const { confirmAsync } = useConfirmDialog()
  const [accounts, setAccounts] = useState<HttpsmsAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [adminName, setAdminName] = useState("")
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)

  const [phoneNumber, setPhoneNumber] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [encrypted, setEncrypted] = useState(false)

  const resolveCardStatus = (status: string): HttpsmsStatus => {
    const normalized = status.toLowerCase()
    return normalized === "active" || normalized === "connected" ? "online" : "offline"
  }

  const resolveStatusText = (status: string): string => {
    const normalized = status.toLowerCase()
    if (normalized === "active") return "Faol"
    if (normalized === "connected") return "Ulangan"
    if (normalized === "disconnected") return "Uzilgan"
    return status || "Noma'lum"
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
      const res = await fetch("/api/integrations/httpsms/status")
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Status yuklashda xatolik")
      }
      setAccounts(body.accounts || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [isAdmin])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  useEffect(() => {
    const loadMe = async () => {
      try {
        const res = await fetch("/api/me", { credentials: "include" })
        const body = await readJsonSafe(res)
        if (res.ok) {
          const name = (body?.user?.name || body?.user?.email || "").trim()
          setAdminName(name)
          setIsAdmin(Boolean(body?.user?.isAdmin || body?.membership?.role === "admin"))
        }
      } catch {
        setIsAdmin(false)
      }
    }

    void loadMe()
  }, [])

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!phoneNumber.trim() || !apiKey.trim()) {
      setError("Telefon raqam va API key talab qilinadi")
      return
    }

    setConnecting(true)
    setError(null)
    try {
      const resolvedName = adminName.trim() || "Admin"
      const res = await fetchWithCsrf("/api/integrations/httpsms/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber: phoneNumber.trim(),
          apiKey: apiKey.trim(),
          name: resolvedName,
          encrypted,
        }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Ulanishda xatolik")
      }
      setPhoneNumber("")
      setApiKey("")
      setEncrypted(false)
      await loadStatus()
      setDialogOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ulanishda xatolik")
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async (accountId: string) => {
    const confirmed = await confirmAsync({
      title: "SMS akkauntni uzish",
      message: "Ushbu SMS raqamini uzmoqchimisiz?",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDeleting(accountId)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/integrations/httpsms/status?id=${accountId}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const body = await readJsonSafe(res)
        throw new Error(body.error || "Uzishda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Uzishda xatolik")
    } finally {
      setDeleting(null)
    }
  }

  if (isAdmin === false) {
    return null
  }

  const cards = loading || accounts.length === 0 ? [null] : accounts

  return (
    <>
      {cards.map((account) => (
        <IntegrationCard
          key={account?.id ?? "httpsms-empty"}
          icon={<MessageSquareText className="h-4 w-4 text-white" />}
          title="httpSMS"
          description={account?.name ?? "SMS xabarlari"}
          status={account ? resolveCardStatus(account.status) : "offline"}
          statusSubtitle={account?.phoneNumber ?? undefined}
          gradientClass="from-amber-500 to-orange-500"
          loading={loading || refreshing}
          onAction={!account ? () => setDialogOpen(true) : undefined}
          actionLabel="Ulash"
          actionDisabled={connecting}
          onManage={account ? () => void loadStatus() : undefined}
          manageLabel="Yangilash"
          onDisconnect={account ? () => void handleDisconnect(account.id) : undefined}
          disconnectDisabled={Boolean(account && deleting === account.id)}
          footerNote={account ? resolveStatusText(account.status) : undefined}
        >
          {error ? (
            <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
              {error}
            </div>
          ) : null}
          {!account && !loading ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Workspace SMS yuborishi uchun httpSMS API key va raqamni ulang.
            </p>
          ) : null}
        </IntegrationCard>
      ))}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>httpSMS ulash</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleConnect} className="space-y-4">
            <div className="space-y-2">
              <Label>Akkaunt nomi</Label>
              <div className="rounded-md border border-border bg-neutral-200/40 dark:bg-neutral-800/40 px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
                {adminName || "Admin"}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="httpsms-phone">Telefon raqamingiz</Label>
              <Input
                id="httpsms-phone"
                placeholder="+998901234567"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="httpsms-api-key">httpSMS API Key</Label>
              <div className="relative">
                <Key className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <Input
                  id="httpsms-api-key"
                  type="password"
                  className="pl-9"
                  placeholder="uk_..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  required
                />
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                httpSMS panelidan Account API Key oling.
              </p>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <p className="text-sm font-medium">Encrypted SMS</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">httpSMS encrypted flag ishlatiladi</p>
              </div>
              <Switch checked={encrypted} onCheckedChange={setEncrypted} />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={connecting}
              >
                Bekor qilish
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
