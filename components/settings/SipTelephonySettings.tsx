"use client"

import { useCallback, useEffect, useState } from "react"
import { CheckCircle, Copy, Key, Loader2, PhoneCall, RefreshCw, Trash2 } from "lucide-react"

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
import { fetchWithNetworkError } from "@/lib/client/error-handling"

type SipCountryCode = "UZ" | "TR"
type SipPbxType = "asterisk_ari" | "sipuni"

type SipAccount = {
  id: string
  name: string
  phoneNumber: string | null
  status: string
  pbxType: SipPbxType
  countryCode: SipCountryCode | null
  ariBaseUrl: string | null
  ariApplication: string | null
  endpointTemplate: string | null
  sipuniUser: string | null
  sipnumber: string | null
  sipnumber2: string | null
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

const PBX_TYPE_OPTIONS: Array<{ value: SipPbxType; label: string; hint: string }> = [
  {
    value: "sipuni",
    label: "Sipuni / Fonix (cloud)",
    hint: "Cloud PBX, server kerak emas. Fonix yoki Sipuni'dan user ID + secret oling.",
  },
  {
    value: "asterisk_ari",
    label: "Asterisk PBX (self-hosted)",
    hint: "O'z Asterisk serveringiz uchun. ARI HTTP credentials va endpoint template kerak.",
  },
]

function getSipCountryOption(value: SipCountryCode) {
  return SIP_COUNTRY_OPTIONS.find((option) => option.value === value) ?? DEFAULT_SIP_COUNTRY_OPTION
}

function getSipCountryLabel(value: SipCountryCode | null) {
  if (!value) return "Davlat aniqlanmagan"
  return getSipCountryOption(value).label
}

function getPbxTypeLabel(value: SipPbxType): string {
  return PBX_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? value
}

function createWebhookSecret(): string {
  const bytes = new Uint8Array(24)
  window.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

type WebhookField = { id: string; label: string; value: string }

/** PBX'ga kiritiladigan tayyor qiymatlar; secret keyin API orqali qaytarilmaydi. */
function buildWebhookFields(pbxType: SipPbxType, accountId: string, secret: string): WebhookField[] {
  const base = `${window.location.origin}/api/public/telephony`
  if (pbxType === "sipuni") {
    return [
      {
        id: "sip-webhook-url",
        label: "Webhook URL",
        value: `${base}/sipuni/webhook?${new URLSearchParams({ accountId, secret })}`,
      },
    ]
  }
  return [
    { id: "sip-webhook-url", label: "Webhook URL", value: `${base}/sip/webhook` },
    { id: "sip-webhook-auth", label: "Authorization header", value: `Bearer ${secret}` },
    { id: "sip-webhook-account", label: "accountId (JSON body)", value: accountId },
  ]
}

export function SipTelephonySettings() {
  const { confirmAsync } = useConfirmDialog()
  const [accounts, setAccounts] = useState<SipAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [adminName, setAdminName] = useState("")

  const [pbxType, setPbxType] = useState<SipPbxType>("sipuni")
  const [countryCode, setCountryCode] = useState<SipCountryCode>("UZ")
  const [phoneNumber, setPhoneNumber] = useState("")
  const [callerId, setCallerId] = useState("")
  const [webhookSecret, setWebhookSecret] = useState("")
  const [webhookFields, setWebhookFields] = useState<WebhookField[] | null>(null)
  const [copiedField, setCopiedField] = useState<string | null>(null)

  // Asterisk fields
  const [ariBaseUrl, setAriBaseUrl] = useState("")
  const [ariUsername, setAriUsername] = useState("")
  const [ariPassword, setAriPassword] = useState("")
  const [ariApplication, setAriApplication] = useState("crmfy")
  const [endpointTemplate, setEndpointTemplate] = useState(DEFAULT_SIP_COUNTRY_OPTION.endpointTemplate)

  // Sipuni fields
  const [sipuniUser, setSipuniUser] = useState("")
  const [sipuniSecret, setSipuniSecret] = useState("")
  const [sipnumber, setSipnumber] = useState("")
  const [sipnumber2, setSipnumber2] = useState("")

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
      const res = await fetchWithNetworkError("/api/integrations/sip/status", { credentials: "include" })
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
        const res = await fetchWithNetworkError("/api/me", { credentials: "include" })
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
    setPbxType("sipuni")
    setCountryCode("UZ")
    setPhoneNumber("")
    setCallerId("")
    setWebhookSecret(createWebhookSecret())
    setAriBaseUrl("")
    setAriUsername("")
    setAriPassword("")
    setAriApplication("crmfy")
    setEndpointTemplate(getSipCountryOption("UZ").endpointTemplate)
    setSipuniUser("")
    setSipuniSecret("")
    setSipnumber("")
    setSipnumber2("")
  }

  const handleCountryChange = (value: SipCountryCode) => {
    setCountryCode(value)
    setEndpointTemplate(getSipCountryOption(value).endpointTemplate)
  }

  const handleDialogOpenChange = (open: boolean) => {
    // Ulanish javobi (xato yoki webhook qiymatlari) shu oynada ko'rsatiladi; Esc uni yashirib qo'ymasin.
    if (connecting && !webhookFields) return
    setDialogOpen(open)
    if (!open) {
      setWebhookFields(null)
      setCopiedField(null)
      setConnectError(null)
    }
  }

  const handleCopy = async (field: WebhookField) => {
    try {
      await navigator.clipboard.writeText(field.value)
      setCopiedField(field.id)
    } catch (err) {
      console.error("Webhook qiymatini nusxalashda xatolik", err)
    }
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setConnecting(true)
    setConnectError(null)
    try {
      const commonBody = {
        pbxType,
        name: adminName ? `${pbxType === "sipuni" ? "Sipuni" : "SIP"} ${adminName}` : undefined,
        countryCode,
        phoneNumber: phoneNumber.trim(),
        callerId: callerId.trim() || undefined,
        webhookSecret: webhookSecret.trim(),
      }
      const body =
        pbxType === "sipuni"
          ? {
              ...commonBody,
              sipuniUser: sipuniUser.trim(),
              sipuniSecret: sipuniSecret.trim(),
              sipnumber: sipnumber.trim(),
              sipnumber2: sipnumber2.trim() || undefined,
            }
          : {
              ...commonBody,
              ariBaseUrl: ariBaseUrl.trim(),
              ariUsername: ariUsername.trim(),
              ariPassword,
              ariApplication: ariApplication.trim(),
              endpointTemplate: endpointTemplate.trim(),
            }
      const res = await fetchWithCsrf("/api/integrations/sip/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const responseBody = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(responseBody.error || "SIP ulashda xatolik")
      }
      setWebhookFields(buildWebhookFields(pbxType, responseBody.account.id, commonBody.webhookSecret))
      resetForm()
      await loadStatus()
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "SIP ulashda xatolik")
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

  const currentPbxOption = PBX_TYPE_OPTIONS.find((option) => option.value === pbxType) ?? PBX_TYPE_OPTIONS[0]

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <PhoneCall className="h-5 w-5 text-primary" />
            SIP / PBX telefoniya
          </CardTitle>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
            <DialogTrigger asChild>
              <Button size="sm">{accounts.length > 0 ? "Yana raqam ulash" : "Ulash"}</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>{webhookFields ? "Webhookni PBX'da sozlang" : "SIP / PBX ulash"}</DialogTitle>
                <DialogDescription>
                  {webhookFields
                    ? "Raqam ulandi. Kiruvchi qo'ng'iroqlar CRM'ga tushishi uchun quyidagi qiymatlarni PBX sozlamalariga kiriting. Oyna yopilgach secret qayta ko'rsatilmaydi."
                    : "Cloud PBX (Sipuni/Fonix) yoki o'z Asterisk serveringizni ulang. Davlat raqamlari alohida akkaunt sifatida sozlanadi."}
                </DialogDescription>
              </DialogHeader>
              {webhookFields ? (
              <div className="space-y-4">
                {webhookFields.map((field) => (
                  <div key={field.id} className="space-y-2">
                    <Label htmlFor={field.id}>{field.label}</Label>
                    <div className="flex items-center gap-2">
                      <Input id={field.id} value={field.value} readOnly className="font-mono text-xs" onFocus={(e) => e.target.select()} />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`${field.label}: ${copiedField === field.id ? "nusxalandi" : "nusxa olish"}`}
                        onClick={() => void handleCopy(field)}
                      >
                        <Copy className="mr-2 h-4 w-4" /> {copiedField === field.id ? "Nusxalandi" : "Nusxa olish"}
                      </Button>
                    </div>
                  </div>
                ))}
                <DialogFooter>
                  <Button type="button" onClick={() => handleDialogOpenChange(false)}>
                    Tayyor
                  </Button>
                </DialogFooter>
              </div>
              ) : (
              <form onSubmit={handleConnect} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="sip-pbx-type">PBX turi</Label>
                  <Select value={pbxType} onValueChange={(value) => setPbxType(value as SipPbxType)}>
                    <SelectTrigger id="sip-pbx-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PBX_TYPE_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">{currentPbxOption.hint}</p>
                </div>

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

                {pbxType === "sipuni" ? (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="sipuni-user">Sipuni user ID</Label>
                        <Input id="sipuni-user" value={sipuniUser} onChange={(e) => setSipuniUser(e.target.value)} placeholder="123456" required />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="sipuni-secret">Sipuni secret</Label>
                        <div className="relative">
                          <Key className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                          <Input id="sipuni-secret" type="password" className="pl-9" value={sipuniSecret} onChange={(e) => setSipuniSecret(e.target.value)} required />
                        </div>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="sipnumber">Xodim ichki SIP raqami (sipnumber)</Label>
                        <Input id="sipnumber" value={sipnumber} onChange={(e) => setSipnumber(e.target.value)} placeholder="101" required />
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Qaysi xodim raqami orqali qo&apos;ng&apos;iroq boshlash kerakligini ko&apos;rsating.</p>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="sipnumber2">Ikkinchi SIP raqam (ixtiyoriy)</Label>
                        <Input id="sipnumber2" value={sipnumber2} onChange={(e) => setSipnumber2(e.target.value)} placeholder="102" />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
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
                        <code>{countryOption.endpointTemplate}</code>. CRMFY {"{phone}"} o&apos;rniga mijoz raqamini qo&apos;yadi.
                      </p>
                    </div>
                  </div>
                )}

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
                  {pbxType === "sipuni"
                    ? "Webhook URL ulangandan keyin shu yerda ko'rsatiladi. Uni Sipuni dashboard'da Integratsiyalar bo'limiga qo'yasiz."
                    : "Webhook URL, Authorization header va accountId ulangandan keyin shu yerda ko'rsatiladi. PBX call eventlarni shu URL'ga yuboradi."}
                </div>
                {connectError && (
                  <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
                    {connectError}
                  </p>
                )}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)} disabled={connecting}>
                    Bekor qilish
                  </Button>
                  <Button type="submit" disabled={connecting}>
                    {connecting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Ulash
                  </Button>
                </DialogFooter>
              </form>
              )}
            </DialogContent>
          </Dialog>

          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
          <Button variant="outline" size="sm" onClick={() => void loadStatus()} disabled={refreshing} aria-label="Yangilash">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}


        {loading ? (
          <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
          </div>
        ) : (
          <div className="space-y-3">
            {accounts.map((account) => (
              <div key={account.id} className="flex items-center justify-between rounded-md border border-border p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                    <PhoneCall className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-950 dark:text-neutral-50">{account.name}</p>
                    <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                      {getPbxTypeLabel(account.pbxType)} · {getSipCountryLabel(account.countryCode)} · {account.phoneNumber}
                      {account.pbxType === "asterisk_ari" && account.ariBaseUrl ? ` · ${account.ariBaseUrl}` : ""}
                      {account.pbxType === "sipuni" && account.sipnumber ? ` · ext ${account.sipnumber}` : ""}
                    </p>
                    <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                      ID: <code>{account.id}</code>
                    </p>
                    <p className="flex items-center gap-1 text-xs text-orange-500">
                      {account.status === "active" ? <CheckCircle className="h-3 w-3" /> : null}
                      {account.status === "active" ? "Ulangan" : account.status}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={`${account.name}: uzish`}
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
