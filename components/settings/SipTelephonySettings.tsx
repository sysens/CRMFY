"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { CheckCircle, Key, Loader2, PhoneCall, RefreshCw, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

type SipCountryCode = "UZ" | "TR"

type SipAccount = {
  id: string
  name: string
  phoneNumber: string | null
  status: string
  pbxType: string
  countryCode: SipCountryCode | null
  ariBaseUrl: string | null
  ariApplication: string | null
  endpointTemplate: string | null
}

type CurrentUserResponse = {
  user?: {
    name?: string | null
    email?: string | null
    isAdmin?: boolean
  }
  membership?: {
    role?: string | null
  }
}

const readJsonSafe = async (res: Response) => {
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

const SIP_COUNTRY_OPTIONS: Array<{
  value: SipCountryCode
  label: string
  phonePlaceholder: string
  endpointTemplate: string
}> = [
  {
    value: "UZ",
    label: "O'zbekiston (+998)",
    phonePlaceholder: "+998901234567",
    endpointTemplate: "PJSIP/{phone}@uztelecom-trunk",
  },
  {
    value: "TR",
    label: "Turkiya (+90)",
    phonePlaceholder: "+905301234567",
    endpointTemplate: "PJSIP/{phone}@turktelekom-trunk",
  },
]
const DEFAULT_SIP_COUNTRY_OPTION = SIP_COUNTRY_OPTIONS[0]

function getSipCountryOption(value: SipCountryCode) {
  return SIP_COUNTRY_OPTIONS.find((option) => option.value === value) ?? DEFAULT_SIP_COUNTRY_OPTION
}

function getSipCountryLabel(value: SipCountryCode | null) {
  if (!value) return "Davlat aniqlanmagan"
  return getSipCountryOption(value).label
}

function createWebhookSecret(): string {
  const bytes = new Uint8Array(24)
  window.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export function SipTelephonySettings() {
  const { confirmAsync } = useConfirmDialog()
  const [accounts, setAccounts] = useState<SipAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [adminName, setAdminName] = useState("")

  const [countryCode, setCountryCode] = useState<SipCountryCode>("UZ")
  const [phoneNumber, setPhoneNumber] = useState("")
  const [ariBaseUrl, setAriBaseUrl] = useState("")
  const [ariUsername, setAriUsername] = useState("")
  const [ariPassword, setAriPassword] = useState("")
  const [ariApplication, setAriApplication] = useState("crmfy")
  const [endpointTemplate, setEndpointTemplate] = useState(DEFAULT_SIP_COUNTRY_OPTION.endpointTemplate)
  const [callerId, setCallerId] = useState("")
  const [webhookSecret, setWebhookSecret] = useState("")

  const webhookUrl = useMemo(() => "/api/public/telephony/sip/webhook", [])
  const countryOption = getSipCountryOption(countryCode)

  const loadStatus = useCallback(async () => {
    if (isAdmin === false) {
      setLoading(false)
      setRefreshing(false)
      return
    }

    setRefreshing(true)
    setError(null)
    try {
      const res = await fetch("/api/integrations/sip/status", { credentials: "include" })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "SIP statusini yuklashda xatolik")
      }
      setAccounts(body.accounts || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "SIP statusini yuklashda xatolik")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [isAdmin])

  useEffect(() => {
    const loadMe = async () => {
      try {
        const res = await fetch("/api/me", { credentials: "include" })
        const body = (await readJsonSafe(res)) as CurrentUserResponse
        if (res.ok) {
          const name = (body.user?.name || body.user?.email || "").trim()
          setAdminName(name)
          setIsAdmin(body.membership?.role === "admin")
          return
        }
      } catch {
      }
      setIsAdmin(false)
    }

    void loadMe()
  }, [])

  useEffect(() => {
    if (isAdmin === null) return
    void loadStatus()
  }, [isAdmin, loadStatus])

  useEffect(() => {
    if (dialogOpen && !webhookSecret) {
      setWebhookSecret(createWebhookSecret())
    }
  }, [dialogOpen, webhookSecret])

  const resetForm = () => {
    setCountryCode("UZ")
    setPhoneNumber("")
    setAriBaseUrl("")
    setAriUsername("")
    setAriPassword("")
    setAriApplication("crmfy")
    setEndpointTemplate(getSipCountryOption("UZ").endpointTemplate)
    setCallerId("")
    setWebhookSecret(createWebhookSecret())
  }

  const handleCountryChange = (value: SipCountryCode) => {
    setCountryCode(value)
    setEndpointTemplate(getSipCountryOption(value).endpointTemplate)
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setConnecting(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/sip/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: adminName ? `SIP ${adminName}` : undefined,
          countryCode,
          phoneNumber: phoneNumber.trim(),
          ariBaseUrl: ariBaseUrl.trim(),
          ariUsername: ariUsername.trim(),
          ariPassword,
          ariApplication: ariApplication.trim(),
          endpointTemplate: endpointTemplate.trim(),
          callerId: callerId.trim() || undefined,
          webhookSecret: webhookSecret.trim(),
        }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "SIP ulashda xatolik")
      }
      resetForm()
      await loadStatus()
      setDialogOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "SIP ulashda xatolik")
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async (accountId: string) => {
    const confirmed = await confirmAsync({
      title: "SIP telefoniyani uzish",
      message: "Ushbu SIP/PBX akkauntini uzmoqchimisiz?",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDeleting(accountId)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/integrations/sip/status?id=${accountId}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const body = await readJsonSafe(res)
        throw new Error(body.error || "SIP uzishda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "SIP uzishda xatolik")
    } finally {
      setDeleting(null)
    }
  }

  if (isAdmin === false) {
    return null
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <PhoneCall className="h-5 w-5 text-orange-500" />
            SIP / PBX telefoniya
          </CardTitle>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm">{accounts.length > 0 ? "Yana raqam ulash" : "Ulash"}</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>SIP / Asterisk ARI ulash</DialogTitle>
                <DialogDescription>
                  Har bir davlat raqamini alohida SIP/PBX akkaunt sifatida ulang. UZ va TR trunklari bir vaqtda faol turadi.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleConnect} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="sip-country">Davlat / trunk</Label>
                    <Select value={countryCode} onValueChange={(value) => handleCountryChange(value as SipCountryCode)}>
                      <SelectTrigger id="sip-country" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SIP_COUNTRY_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sip-phone">Telefon raqam / Caller ID</Label>
                    <Input id="sip-phone" placeholder={countryOption.phonePlaceholder} value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} required />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sip-ari-app">ARI application</Label>
                  <Input id="sip-ari-app" value={ariApplication} onChange={(e) => setAriApplication(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sip-ari-url">ARI base URL</Label>
                  <Input id="sip-ari-url" placeholder="https://pbx.example.uz:8088" value={ariBaseUrl} onChange={(e) => setAriBaseUrl(e.target.value)} required />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="sip-ari-user">ARI username</Label>
                    <Input id="sip-ari-user" value={ariUsername} onChange={(e) => setAriUsername(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sip-ari-password">ARI password</Label>
                    <div className="relative">
                      <Key className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                      <Input id="sip-ari-password" type="password" className="pl-9" value={ariPassword} onChange={(e) => setAriPassword(e.target.value)} required />
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sip-endpoint-template">Asterisk endpoint template</Label>
                  <Input id="sip-endpoint-template" value={endpointTemplate} onChange={(e) => setEndpointTemplate(e.target.value)} required />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {countryCode === "UZ" ? "Uztelecom" : "Turk Telekom"} uchun default:{" "}
                    <code>{countryOption.endpointTemplate}</code>. CRMFY {"{phone}"} o'rniga mijoz raqamini qo'yadi.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="sip-caller-id">Caller ID override</Label>
                    <Input id="sip-caller-id" value={callerId} onChange={(e) => setCallerId(e.target.value)} placeholder="ixtiyoriy" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sip-webhook-secret">Webhook secret</Label>
                    <Input id="sip-webhook-secret" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} required />
                  </div>
                </div>
                <div className="rounded-md border border-border bg-neutral-200/40 dark:bg-neutral-800/40 p-3 text-xs text-neutral-500 dark:text-neutral-400">
                  PBX webhook URL: <code>{webhookUrl}</code>. PBX bu endpointga <code>Authorization: Bearer &lt;secret&gt;</code> bilan call event yuboradi.
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={connecting}>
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

          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
          <Button variant="outline" size="sm" onClick={() => void loadStatus()} disabled={refreshing}>
            <RefreshCw className="mr-2 h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <p className="rounded-md border border-border bg-neutral-200/40 dark:bg-neutral-800/40 p-3 text-sm text-neutral-500 dark:text-neutral-400">
          O&apos;zbekiston va Turkiya raqamlarini ketma-ket ulang. Qo&apos;ng&apos;iroq mijoz raqami prefiksiga qarab mos trunk orqali chiqadi.
        </p>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
          </div>
        ) : (
          <div className="space-y-3">
            {accounts.map((account) => (
              <div key={account.id} className="flex items-center justify-between rounded-md border border-border p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-500/10">
                    <PhoneCall className="h-5 w-5 text-orange-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-950 dark:text-neutral-50">{account.name}</p>
                    <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                      {getSipCountryLabel(account.countryCode)} ·
                      {account.phoneNumber} · {account.ariBaseUrl}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-orange-500">
                      <CheckCircle className="h-3 w-3" /> {account.status}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => void handleDisconnect(account.id)}
                  disabled={deleting === account.id}
                >
                  {deleting === account.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
