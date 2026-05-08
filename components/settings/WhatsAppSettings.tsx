"use client"

import { useEffect, useState } from "react"
import { Loader2, RefreshCw, CheckCircle, AlertCircle, Link as LinkIcon, Shield, PlugZap, Unplug, Phone } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface WhatsAppAccount {
  id: string
  name: string
  phoneNumber?: string
  status: string
  createdAt: string
}

interface StatusResponse {
  account: WhatsAppAccount | null
  webhookUrl?: string
  verifyTokenConfigured?: boolean
  apiConfigured?: boolean
  error?: string
}

const WhatsAppSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [account, setAccount] = useState<WhatsAppAccount | null>(null)
  const [webhookUrl, setWebhookUrl] = useState("")
  const [verifyTokenConfigured, setVerifyTokenConfigured] = useState(false)
  const [apiConfigured, setApiConfigured] = useState(false)

  const [name, setName] = useState("WhatsApp")
  const [phoneNumber, setPhoneNumber] = useState("")

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void loadStatus()
  }, [])

  const loadStatus = async () => {
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetch("/api/integrations/whatsapp/status")
      const body: StatusResponse = await res.json().catch(() => ({} as StatusResponse))

      setWebhookUrl(body.webhookUrl || "")
      setVerifyTokenConfigured(Boolean(body.verifyTokenConfigured))
      setApiConfigured(Boolean(body.apiConfigured))

      if (res.status === 404) {
        setAccount(null)
      } else if (!res.ok) {
        throw new Error(body.error || "Status yuklashda xatolik")
      } else {
        setAccount(body.account || null)
        if (body.account?.name) setName(body.account.name)
        if (body.account?.phoneNumber) setPhoneNumber(body.account.phoneNumber)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  const handleConnect = async () => {
    if (!phoneNumber.trim()) {
      setError("WhatsApp raqamingizni kiriting")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/whatsapp/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          phoneNumber: phoneNumber.trim(),
          name: name.trim() || "WhatsApp" 
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || "Ulashda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ulashda xatolik")
    } finally {
      setSaving(false)
    }
  }

  const handleDisconnect = async () => {
    const confirmed = await confirmAsync({
      title: "WhatsApp integratsiyasini uzish",
      message: "WhatsApp integratsiyasini uzmoqchimisiz?",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/whatsapp/status", { method: "DELETE" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || "Uzishda xatolik")
      }
      setAccount(null)
      setPhoneNumber("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Uzishda xatolik")
    } finally {
      setDeleting(false)
    }
  }

  const handleCopyWebhook = async () => {
    if (!webhookUrl || !navigator?.clipboard) return
    try {
      await navigator.clipboard.writeText(webhookUrl)
    } catch (err) {
      console.error("Webhook URL ni nusxalashda xatolik", err)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>WhatsApp</CardTitle>
          <CardDescription>WhatsApp Cloud API orqali mijozlardan kelgan xabarlarni qabul qiling.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
          <Button variant="outline" size="sm" onClick={() => void loadStatus()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-destructive bg-destructive/10 p-3 rounded-md border border-destructive/20">{error}</p>}

        <div className="rounded-md border border-border bg-neutral-200 dark:bg-neutral-800 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-neutral-950 dark:text-neutral-50">
            <Shield className="h-4 w-4" />
            <span>API konfiguratsiyasi (.env)</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className={`flex items-center gap-2 ${apiConfigured ? 'text-orange-500' : 'text-amber-600'}`}>
              {apiConfigured ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
              <span>WHATSAPP_PHONE_NUMBER_ID va WHATSAPP_ACCESS_TOKEN</span>
            </div>
            <div className={`flex items-center gap-2 ${verifyTokenConfigured ? 'text-orange-500' : 'text-amber-600'}`}>
              {verifyTokenConfigured ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
              <span>WHATSAPP_VERIFY_TOKEN</span>
            </div>
          </div>
          {!apiConfigured && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-2">
              .env faylida WHATSAPP_PHONE_NUMBER_ID va WHATSAPP_ACCESS_TOKEN ni sozlang. Ularni Meta App &gt; WhatsApp &gt; API Setup dan oling.
            </p>
          )}
        </div>

        <div className="rounded-md border border-border bg-neutral-200 dark:bg-neutral-800 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm text-neutral-950 dark:text-neutral-50">
            <LinkIcon className="h-4 w-4" />
            <span>Webhook URL (Meta'ga qo'shish uchun)</span>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input value={webhookUrl} readOnly className="font-mono text-sm bg-neutral-50 dark:bg-neutral-950" />
            <Button variant="outline" size="sm" onClick={() => void handleCopyWebhook()} disabled={!webhookUrl}>
              Nusxa olish
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
          </div>
        ) : account ? (
          <div className="space-y-4">
            <div className="rounded-md border border-orange-500/20 bg-orange-500/5 p-4">
              <div className="flex items-center gap-3">
                <CheckCircle className="h-5 w-5 text-orange-500" />
                <div>
                  <p className="font-semibold text-neutral-950 dark:text-neutral-50">Ulangan</p>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">{account.name}</p>
                  {account.phoneNumber && (
                    <p className="text-sm text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {account.phoneNumber}
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-xs text-neutral-500 dark:text-neutral-400">
                <span className="rounded border border-border bg-neutral-50/70 dark:bg-neutral-950/70 px-2 py-1">
                  Ulangan: {new Date(account.createdAt).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex gap-2">
              <Button variant="destructive" size="sm" onClick={() => void handleDisconnect()} disabled={deleting}>
                {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Unplug className="mr-2 h-4 w-4" />}Uzish
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-amber-700 bg-amber-50 p-3 rounded-md border border-amber-200">
            <AlertCircle className="h-5 w-5" />
            <div>
              <p className="font-medium">Hali ulanmadi</p>
              <p className="text-xs text-amber-700">WhatsApp raqamingizni kiriting va hisobingizni ulang.</p>
            </div>
          </div>
        )}

        <div className="space-y-4 rounded-md border border-border p-4">
          <div className="flex items-center gap-2 text-sm text-neutral-950 dark:text-neutral-50">
            <Phone className="h-4 w-4" />
            <span>WhatsApp hisobingizni ulash</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Integratsiya nomi</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="WhatsApp" />
            </div>
            <div className="space-y-1">
              <Label>WhatsApp raqamingiz *</Label>
              <Input
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+998901234567"
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">WhatsApp Business hisobingiz raqami</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void handleConnect()} disabled={saving || !apiConfigured} className="bg-orange-500 hover:bg-orange-500/90 text-white">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlugZap className="mr-2 h-4 w-4" />}
              {account ? "Yangilash" : "Ulash"}
            </Button>
            {!apiConfigured && (
              <p className="text-xs text-amber-600 self-center">Avval .env da API tokenlarni sozlang</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default WhatsAppSettings
