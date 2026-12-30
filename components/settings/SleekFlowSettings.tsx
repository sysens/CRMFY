"use client"

import { useEffect, useState, useCallback } from "react"
import { Loader2, RefreshCw, CheckCircle, Trash2, Key, Globe, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface SleekFlowAccount {
  id: string
  name: string
  status: string
  createdAt: string
}

export const SleekFlowSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [accounts, setAccounts] = useState<SleekFlowAccount[]>([])
  const [loading, setLoading] = useState(true)
  // Boshidan true: sahifa ochilishi bilan birinchi yuklash ketadi
  const [refreshing, setRefreshing] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)

  const [apiKey, setApiKey] = useState("")
  const [accountName, setAccountName] = useState("")

  const fetchStatus = useCallback(() =>
    fetch("/api/integrations/sleekflow/status").then(async (res) => {
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body.error || "Status yuklashda xatolik")
      }
      setAccounts(body.accounts || [])
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Status yuklashda xatolik")
    }).finally(() => {
      setLoading(false)
      setRefreshing(false)
    }), [])

  const loadStatus = () => {
    setRefreshing(true)
    setError(null)
    return fetchStatus()
  }

  useEffect(() => {
    void fetchStatus()
  }, [fetchStatus])

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!apiKey) return
    
    setConnecting(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/integrations/sleekflow/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey, name: accountName }),
      })
      
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body.error || "Ulanishda xatolik")
      }
      
      setApiKey("")
      setAccountName("")
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ulanishda xatolik")
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async (accountId: string) => {
    const confirmed = await confirmAsync({
      title: "SleekFlow akkauntni uzish",
      message: "SleekFlow akkauntni uzmoqchimisiz?",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDeleting(accountId)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/integrations/sleekflow/status?id=${accountId}`, { method: "DELETE" })
      if (!res.ok) {
        const body = await res.json()
        throw new Error(body.error || "Uzishda xatolik")
      }
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Uzishda xatolik")
    } finally {
      setDeleting(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
        <CardTitle className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-primary" />
          SleekFlow (TikTok DM)
        </CardTitle>
        <CardDescription>
          SleekFlow orqali TikTok va boshqa kanallarni integratsiya qiling.
        </CardDescription>
      </div>
      <div className="flex items-center gap-2">
        {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
        <Button variant="outline" size="sm" onClick={() => void loadStatus()} disabled={refreshing}>
          <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
        </Button>
      </div>
    </CardHeader>
    <CardContent className="space-y-4">
      {error && <p className="text-sm text-destructive bg-destructive/10 p-3 rounded-md border border-destructive/20">{error}</p>}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
        </div>
      ) : accounts.length > 0 ? (
        <div className="space-y-3">
          {accounts.map((acc) => (
            <div key={acc.id} className="flex flex-col gap-3 p-4 rounded-md border border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                    <Globe className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <p className="font-medium text-neutral-950 dark:text-neutral-50">{acc.name}</p>
                    <p className="text-xs text-orange-500 flex items-center gap-1">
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
              
              <div className="bg-neutral-200 dark:bg-neutral-800 p-3 rounded text-xs space-y-2">
                <p className="font-semibold text-neutral-950 dark:text-neutral-50">Webhook URL:</p>
                <code className="block p-2 bg-neutral-50 dark:bg-neutral-950 border border-border rounded break-all select-all">
                  {typeof window !== 'undefined' ? `${window.location.origin}/api/public/sleekflow/webhook?workspaceId=YOUR_WORKSPACE_ID` : ''}
                </code>
                <p className="text-neutral-500 dark:text-neutral-400">
                  SleekFlow panelida ushbu URL-ni webhook sifatida sozlang.
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <form onSubmit={handleConnect} className="space-y-4 rounded-md border border-border p-4">
          <div className="space-y-2">
            <Label htmlFor="accountName">Akkaunt nomi (ixtiyoriy)</Label>
            <Input 
              id="accountName"
              placeholder="Masalan: SleekFlow Business"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="apiKey">SleekFlow Platform API Key</Label>
            <div className="relative">
              <Key className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
              <Input 
                id="apiKey"
                type="password"
                className="pl-9"
                placeholder="sk_..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                required
              />
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              SleekFlow panelidan (Integrations {' > '} Platform API) olishingiz mumkin.
            </p>
          </div>

          <Button type="submit" disabled={connecting} className="w-full">
            {connecting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            SleekFlow-ni ulash
          </Button>
        </form>
      )}
    </CardContent>
  </Card>
  )
}
