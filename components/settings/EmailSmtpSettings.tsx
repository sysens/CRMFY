"use client"

import { useCallback, useEffect, useState } from "react"
import { CheckCircle, Key, Loader2, Mail, RefreshCw, Trash2 } from "lucide-react"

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
import { Switch } from "@/components/ui/switch"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { fetchWithNetworkError } from "@/lib/client/error-handling"

type EmailAccount = {
  id: string
  name: string
  fromEmail: string | null
  status: string
  smtpHost: string | null
  smtpPort: number | null
  secure: boolean
}

type CurrentUserResponse = {
  user?: {
    name?: string | null
    email?: string | null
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

export function EmailSmtpSettings() {
  const { confirmAsync } = useConfirmDialog()
  const [accounts, setAccounts] = useState<EmailAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [adminName, setAdminName] = useState("")

  const [fromEmail, setFromEmail] = useState("")
  const [fromName, setFromName] = useState("")
  const [replyTo, setReplyTo] = useState("")
  const [smtpHost, setSmtpHost] = useState("")
  const [smtpPort, setSmtpPort] = useState("465")
  const [secure, setSecure] = useState(true)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")

  const loadStatus = useCallback(async () => {
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetchWithNetworkError("/api/integrations/email/status", { credentials: "include" })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Email statusini yuklashda xatolik")
      }
      setAccounts(body.accounts || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email statusini yuklashda xatolik")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const loadMe = async () => {
      try {
        const res = await fetchWithNetworkError("/api/me", { credentials: "include" })
        const body = (await readJsonSafe(res)) as CurrentUserResponse
        if (!active) return
        if (res.ok) {
          const admin = body.membership?.role === "admin"
          setAdminName((body.user?.name || body.user?.email || "").trim())
          setIsAdmin(admin)
          if (admin) void loadStatus()
          return
        }
      } catch {
      }
      setIsAdmin(false)
    }

    void loadMe()
    return () => {
      active = false
    }
  }, [loadStatus])

  const resetForm = () => {
    setFromEmail("")
    setFromName("")
    setReplyTo("")
    setSmtpHost("")
    setSmtpPort("465")
    setSecure(true)
    setUsername("")
    setPassword("")
  }

  const handleDialogOpenChange = (open: boolean) => {
    setDialogOpen(open)
    setConnectError(null)
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setConnecting(true)
    setConnectError(null)
    try {
      const parsedPort = Number.parseInt(smtpPort, 10)
      const res = await fetchWithCsrf("/api/integrations/email/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fromName.trim() || adminName || fromEmail.trim(),
          fromEmail: fromEmail.trim(),
          fromName: fromName.trim() || undefined,
          replyTo: replyTo.trim(),
          smtpHost: smtpHost.trim(),
          smtpPort: parsedPort,
          secure,
          username: username.trim(),
          password,
        }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Email ulashda xatolik")
      }
      resetForm()
      await loadStatus()
      setDialogOpen(false)
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "Email ulashda xatolik")
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async (accountId: string) => {
    const confirmed = await confirmAsync({
      title: "Email integratsiyani uzish",
      message: "Ushbu workspace emailini uzmoqchimisiz?",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDeleting(accountId)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/integrations/email/status?id=${accountId}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const body = await readJsonSafe(res)
        throw new Error(body.error || "Email uzishda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email uzishda xatolik")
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
            <Mail className="h-5 w-5 text-primary" />
            Email SMTP
          </CardTitle>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
            <DialogTrigger asChild>
              <Button size="sm">Ulash</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>Workspace emailini ulash</DialogTitle>
                <DialogDescription>
                  Robotlar emailni shu kompaniyaning SMTP akkaunti orqali yuboradi.
                  {accounts.length > 0 ? " Yangi manzil ulansa, hozirgisi uziladi." : null}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleConnect} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="email-from">From email</Label>
                    <Input id="email-from" type="email" value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email-name">From nomi</Label>
                    <Input id="email-name" value={fromName} onChange={(e) => setFromName(e.target.value)} placeholder="Kompaniya nomi" />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email-reply-to">Reply-to</Label>
                  <Input id="email-reply-to" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="ixtiyoriy" />
                </div>
                <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
                  <div className="space-y-2">
                    <Label htmlFor="smtp-host">SMTP host</Label>
                    <Input id="smtp-host" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.gmail.com" required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp-port">Port</Label>
                    <Input id="smtp-port" inputMode="numeric" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} required />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="smtp-user">SMTP username</Label>
                    <Input id="smtp-user" value={username} onChange={(e) => setUsername(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp-password">SMTP password / app password</Label>
                    <div className="relative">
                      <Key className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                      <Input id="smtp-password" type="password" className="pl-9" value={password} onChange={(e) => setPassword(e.target.value)} required />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border p-3">
                  <div>
                    <p className="text-sm font-medium">SSL/TLS</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">465 uchun odatda yoqilgan, 587 uchun odatda o‘chirilgan bo‘ladi. Ikkalasida ham parol shifrlab yuboriladi.</p>
                  </div>
                  <Switch checked={secure} onCheckedChange={setSecure} aria-label="SSL/TLS" />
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
                    <Mail className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-950 dark:text-neutral-50">{account.name}</p>
                    <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{account.fromEmail} · {account.smtpHost}:{account.smtpPort}</p>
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
