"use client"

import { useCallback, useEffect, useState } from "react"
import { CheckCircle, Loader2, RefreshCw, Trash2, Phone, Key } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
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
import { Switch } from "@/components/ui/switch"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

type HttpsmsAccount = {
  id: string
  name: string
  phoneNumber: string | null
  status: string
  encrypted: boolean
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

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Phone className="h-5 w-5 text-primary" />
            httpSMS (SMS)
          </CardTitle>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm">Ulash</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>httpSMS ulash</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleConnect} className="space-y-4">
                <div className="space-y-2">
                  <Label>Akkaunt nomi</Label>
                  <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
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
                    <Key className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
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
                  <p className="text-xs text-muted-foreground">
                    httpSMS panelidan Account API Key oling.
                  </p>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border p-3">
                  <div>
                    <p className="text-sm font-medium">Encrypted SMS</p>
                    <p className="text-xs text-muted-foreground">httpSMS encrypted flag ishlatiladi</p>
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

          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Button variant="outline" size="sm" onClick={() => void loadStatus()} disabled={refreshing}>
            <RefreshCw className="mr-2 h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p className="text-sm text-destructive bg-destructive/10 p-3 rounded-md border border-destructive/20">
            {error}
          </p>
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
          </div>
        ) : (
          <>
            {accounts.length > 0 && (
              <div className="space-y-3">
                {accounts.map((acc) => (
                  <div key={acc.id} className="flex flex-col gap-3 p-4 rounded-md border border-border">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <Phone className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium text-foreground">{acc.name}</p>
                          <p className="text-xs text-muted-foreground">{acc.phoneNumber}</p>
                          <p className="text-xs text-primary flex items-center gap-1">
                            <CheckCircle className="h-3 w-3" /> Faol
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive/90 hover:bg-destructive/10"
                        onClick={() => void handleDisconnect(acc.id)}
                        disabled={deleting === acc.id}
                      >
                        {deleting === acc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
