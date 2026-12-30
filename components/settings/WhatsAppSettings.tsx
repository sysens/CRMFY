"use client"

import { useEffect, useState } from "react"
import { Loader2, MessageCircle } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { WhatsAppCard } from "@/components/ui/integration-card"
import { Label } from "@/components/ui/label"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { fetchWithNetworkError } from "@/lib/client/error-handling"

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
  const [phoneNumberId, setPhoneNumberId] = useState("")
  const [accessToken, setAccessToken] = useState("")

  const [dialogOpen, setDialogOpen] = useState(false)
  const [forbidden, setForbidden] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void loadStatus()
  }, [])

  const loadStatus = async () => {
    setError(null)
    try {
      const res = await fetchWithNetworkError("/api/integrations/whatsapp/status")
      const body: StatusResponse = await res.json().catch(() => ({} as StatusResponse))
      if (res.status === 403) {
        setForbidden(true)
        return
      }

      setWebhookUrl(body.webhookUrl || "")
      setVerifyTokenConfigured(Boolean(body.verifyTokenConfigured))
      setApiConfigured(Boolean(body.apiConfigured))

      if (!res.ok) throw new Error(body.error || "Status yuklashda xatolik")

      setAccount(body.account || null)
      if (body.account?.name) setName(body.account.name)
      if (body.account?.phoneNumber) setPhoneNumber(body.account.phoneNumber)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    } finally {
      setLoading(false)
    }
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/whatsapp/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          phoneNumber: phoneNumber.trim(),
          name: name.trim() || "WhatsApp",
          phoneNumberId: phoneNumberId.trim() || undefined,
          accessToken: accessToken.trim() || undefined,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || "Ulashda xatolik")
      }
      setAccessToken("")
      setDialogOpen(false)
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
    try {
      const res = await fetchWithCsrf("/api/integrations/whatsapp/status", { method: "DELETE" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || "Uzishda xatolik")
      }
      setAccount(null)
      setPhoneNumber("")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Uzishda xatolik")
    } finally {
      setDeleting(false)
    }
  }

  const handleCopyWebhook = async () => {
    if (!webhookUrl || !navigator?.clipboard) return
    try {
      await navigator.clipboard.writeText(webhookUrl)
      toast.success("Nusxalandi")
    } catch (err) {
      console.error("Webhook URL ni nusxalashda xatolik", err)
      toast.error("Nusxalab bo'lmadi")
    }
  }

  if (forbidden) return null

  // Server kalitlari bo'lsa ID va token ixtiyoriy, lekin faqat birga yuboriladi.
  const credentialsRequired = !apiConfigured || Boolean(phoneNumberId.trim() || accessToken.trim())

  return (
    <>
      <WhatsAppCard
        icon={<MessageCircle className="h-4 w-4 text-white" />}
        title="WhatsApp Business"
        description={account ? account.phoneNumber || account.name : "Meta Cloud API"}
        status={account ? "online" : "offline"}
        loading={loading}
        onDisconnect={account ? () => void handleDisconnect() : undefined}
        disconnectDisabled={deleting}
        onAction={() => setDialogOpen(true)}
        actionLabel={account ? "Sozlash" : "Ulash"}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>WhatsApp Business ulash</DialogTitle>
            <DialogDescription>
              Phone number ID va access token Meta App &gt; WhatsApp &gt; API Setup bo'limida turadi.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConnect} className="space-y-4">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

            <div className="space-y-1">
              <Label htmlFor="whatsapp-cloud-webhook">Webhook URL (Meta'ga qo'shish uchun)</Label>
              <div className="flex gap-2">
                <Input id="whatsapp-cloud-webhook" value={webhookUrl} readOnly className="font-mono text-xs" />
                <Button type="button" variant="outline" onClick={() => void handleCopyWebhook()} disabled={!webhookUrl}>
                  Nusxa olish
                </Button>
              </div>
              {!verifyTokenConfigured && (
                <p className="text-xs text-amber-600">
                  Serverda WHATSAPP_VERIFY_TOKEN sozlanmagan, Meta webhookni tasdiqlay olmaydi.
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="whatsapp-cloud-name">Integratsiya nomi</Label>
              <Input
                id="whatsapp-cloud-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="WhatsApp"
                maxLength={100}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="whatsapp-cloud-phone">WhatsApp raqamingiz *</Label>
              <Input
                id="whatsapp-cloud-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+998901234567"
                minLength={5}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="whatsapp-cloud-phone-id">Phone number ID{credentialsRequired && " *"}</Label>
              <Input
                id="whatsapp-cloud-phone-id"
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                inputMode="numeric"
                pattern="\s*\d{5,32}\s*"
                title="5 tadan 32 tagacha raqam"
                required={credentialsRequired}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="whatsapp-cloud-token">Access token{credentialsRequired && " *"}</Label>
              <Input
                id="whatsapp-cloud-token"
                type="password"
                autoComplete="off"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                minLength={20}
                maxLength={4096}
                required={credentialsRequired}
              />
              {apiConfigured && (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  ID va token bo'sh qolsa, serverdagi kalitlar ishlatiladi.
                </p>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Bekor qilish
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {account ? "Saqlash" : "Ulash"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default WhatsAppSettings
