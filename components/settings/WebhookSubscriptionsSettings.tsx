"use client"

import { useEffect, useMemo, useState } from "react"
import { Link2, Loader2, Plus, RefreshCw, Save, Shield, Trash, Undo2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { Checkbox } from "@/components/ui/checkbox"

interface WebhookSubscription {
  id: string
  url: string
  events: string[]
  enabled: boolean
  createdAt: string
  secret?: string
}

const WebhookSubscriptionsSettings = () => {
  const [subscriptions, setSubscriptions] = useState<WebhookSubscription[]>([])
  const [allowedEvents, setAllowedEvents] = useState<string[]>([])

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newSub, setNewSub] = useState<{ url: string; events: string[]; enabled: boolean }>({ url: "", events: ["*"], enabled: true })
  const [creating, setCreating] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<WebhookSubscription | null>(null)
  const [savingDetail, setSavingDetail] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const selectedEvents = useMemo(() => new Set(detail?.events || []), [detail])

  useEffect(() => {
    void loadSubscriptions()
  }, [])

  const loadSubscriptions = async () => {
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetch("/api/webhook-subscriptions")
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as any).error || "Failed to load webhook subscriptions")
      setSubscriptions((body as any).webhookSubscriptions || [])
      setAllowedEvents((body as any).allowedEvents || [])
    } catch (err: any) {
      setError(err?.message || "Failed to load webhook subscriptions")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  const handleCreate = async () => {
    if (!newSub.url.trim() || newSub.events.length === 0) {
      setError("URL va voqealar kiritilishi shart")
      return
    }
    setCreating(true)
    setError(null)
    try {
      const res = await fetch("/api/webhook-subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: newSub.url.trim(), events: newSub.events, enabled: newSub.enabled }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as any).error || "Failed to create webhook subscription")
      const created = (body as any).webhookSubscription as WebhookSubscription
      setDetail(created)
      setSelectedId(created.id)
      setNewSub({ url: "", events: ["*"], enabled: true })
      await loadSubscriptions()
    } catch (err: any) {
      setError(err?.message || "Failed to create webhook subscription")
    } finally {
      setCreating(false)
    }
  }

  const loadDetail = async (id: string) => {
    setSavingDetail(true)
    setError(null)
    try {
      const res = await fetch(`/api/webhook-subscriptions/${id}`)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as any).error || "Failed to load subscription")
      setDetail((body as any).webhookSubscription as WebhookSubscription)
      setSelectedId(id)
    } catch (err: any) {
      setError(err?.message || "Failed to load subscription")
    } finally {
      setSavingDetail(false)
    }
  }

  const toggleEvent = (event: string) => {
    if (!detail) return
    const next = selectedEvents.has(event)
      ? detail.events.filter((e) => e !== event)
      : [...detail.events.filter((e) => e !== "*"), event]
    setDetail({ ...detail, events: next })
  }

  const handleSaveDetail = async () => {
    if (!detail) return
    if (!detail.url.trim() || detail.events.length === 0) {
      setError("URL va voqealar kiritilishi shart")
      return
    }
    setSavingDetail(true)
    setError(null)
    try {
      const res = await fetch(`/api/webhook-subscriptions/${detail.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: detail.url.trim(), events: detail.events, enabled: detail.enabled }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as any).error || "Failed to update subscription")
      setDetail((body as any).webhookSubscription as WebhookSubscription)
      await loadSubscriptions()
    } catch (err: any) {
      setError(err?.message || "Failed to update subscription")
    } finally {
      setSavingDetail(false)
    }
  }

  const handleRegenerate = async () => {
    if (!detail) return
    setRegenerating(true)
    setError(null)
    try {
      const res = await fetch(`/api/webhook-subscriptions/${detail.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerateSecret: true }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as any).error || "Failed to regenerate secret")
      setDetail((body as any).webhookSubscription as WebhookSubscription)
      await loadSubscriptions()
    } catch (err: any) {
      setError(err?.message || "Failed to regenerate secret")
    } finally {
      setRegenerating(false)
    }
  }

  const handleDelete = async (id: string) => {
    setDeletingId(id)
    setError(null)
    try {
      const res = await fetch(`/api/webhook-subscriptions/${id}`, { method: "DELETE" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as any).error || "Failed to delete subscription")
      await loadSubscriptions()
      if (selectedId === id) {
        setSelectedId(null)
        setDetail(null)
      }
    } catch (err: any) {
      setError(err?.message || "Failed to delete subscription")
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Webhook obunalari</CardTitle>
          <CardDescription>CRM voqealarini o'z manzillaringizga yuboring.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Button variant="outline" size="sm" onClick={() => void loadSubscriptions()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-md border border-border p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-foreground">Yangi obuna</p>
                <p className="text-xs text-muted-foreground">URL manzilini ko'rsating va qabul qilinadigan voqealarni tanlang.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setNewSub({ url: "", events: ["*"], enabled: true })}>
                Tozalash
              </Button>
            </div>
            <div className="space-y-2">
              <div className="space-y-1">
                <Label>URL manzili</Label>
                <Input
                  value={newSub.url}
                  onChange={(e) => setNewSub((p) => ({ ...p, url: e.target.value }))}
                  placeholder="https://example.com/webhooks"
                />
              </div>
              <div className="space-y-1">
                <Label>Voqealar</Label>
                <div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto rounded-md border border-border p-2 text-sm">
                  {allowedEvents.map((event) => {
                    const checked = newSub.events.includes(event)
                    return (
                      <div key={event} className="flex items-center gap-2">
                        <Checkbox
                          id={`new-event-${event}`}
                          checked={checked}
                          onCheckedChange={(checked) => {
                            setNewSub((prev) => ({
                              ...prev,
                              events: checked
                                ? [...prev.events, event]
                                : prev.events.filter((ev) => ev !== event),
                            }))
                          }}
                        />
                        <label htmlFor={`new-event-${event}`} className="text-sm font-normal text-foreground cursor-pointer">
                          {event}
                        </label>
                      </div>
                    )
                  })}
                  {allowedEvents.length === 0 && <span className="text-xs text-muted-foreground">Voqealar yuklanmadi.</span>}
                </div>
              </div>
                <div className="flex items-center gap-2 pt-2">
                  <Checkbox
                    id="new-sub-enabled"
                    checked={newSub.enabled}
                    onCheckedChange={(checked) => setNewSub((p) => ({ ...p, enabled: Boolean(checked) }))}
                  />
                  <Label htmlFor="new-sub-enabled" className="text-sm font-normal cursor-pointer">
                    Yoqilgan
                  </Label>
                </div>
            </div>
            <Button onClick={() => void handleCreate()} disabled={creating}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              Obunani yaratish
            </Button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Obunalar</h3>
              <span className="text-xs text-muted-foreground">jami {subscriptions.length} ta</span>
            </div>
            <div className="overflow-hidden rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>URL manzili</TableHead>
                    <TableHead>Voqealar</TableHead>
                    <TableHead>Holat</TableHead>
                    <TableHead className="text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-sm text-muted-foreground">
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : subscriptions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-sm text-muted-foreground">
                        Hozircha webhook obunalari yo'q.
                      </TableCell>
                    </TableRow>
                  ) : (
                    subscriptions.map((sub) => (
                      <TableRow key={sub.id} className={selectedId === sub.id ? "bg-muted" : undefined}>
                        <TableCell className="text-sm font-medium text-foreground">
                          <div className="flex items-center gap-2 break-all">
                            <Link2 className="h-4 w-4 text-muted-foreground" /> {sub.url}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{sub.events.join(", ")}</TableCell>
                        <TableCell className="text-sm text-foreground">{sub.enabled ? "Yoqilgan" : "O'chirilgan"}</TableCell>
                        <TableCell className="text-right text-sm">
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="sm" onClick={() => void loadDetail(sub.id)}>
                              Ko'rish
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive/90"
                              onClick={() => void handleDelete(sub.id)}
                              disabled={deletingId === sub.id}
                            >
                              {deletingId === sub.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash className="mr-2 h-4 w-4" />}
                              O'chirish
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {detail && selectedId && (
              <div className="space-y-3 rounded-md border border-border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Obuna ma'lumotlari</p>
                    <p className="text-xs text-muted-foreground">ID: {detail.id}</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>
                    Yopish
                  </Button>
                </div>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <Label>URL manzili</Label>
                    <Input
                      value={detail.url}
                      onChange={(e) => setDetail({ ...detail, url: e.target.value })}
                      placeholder="https://example.com/webhooks"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Voqealar</Label>
                    <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-md border border-border p-2 text-sm">
                      {allowedEvents.map((event) => {
                        const checked = selectedEvents.has(event)
                        return (
                          <div key={event} className="flex items-center gap-2">
                            <Checkbox
                              id={`detail-event-${event}`}
                              checked={checked}
                              onCheckedChange={() => toggleEvent(event)}
                            />
                            <label htmlFor={`detail-event-${event}`} className="text-sm font-normal text-foreground cursor-pointer">
                              {event}
                            </label>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                    <div className="flex items-center gap-2 pt-2">
                      <Checkbox
                        id="detail-sub-enabled"
                        checked={detail.enabled}
                        onCheckedChange={(checked) => setDetail({ ...detail, enabled: Boolean(checked) })}
                      />
                      <Label htmlFor="detail-sub-enabled" className="text-sm font-normal cursor-pointer">
                        Yoqilgan
                      </Label>
                    </div>
                </div>
                {detail.secret && (
                  <div className="space-y-1 rounded-md border border-border bg-muted p-3">
                    <p className="text-xs font-semibold text-muted-foreground">Imzo kaliti (secret)</p>
                    <code className="block break-all text-xs text-foreground">{detail.secret}</code>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void handleSaveDetail()} disabled={savingDetail}>
                    {savingDetail ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    Saqlash
                  </Button>
                  <Button variant="outline" onClick={() => void handleRegenerate()} disabled={regenerating}>
                    {regenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Shield className="mr-2 h-4 w-4" />}
                    Kalitni yangilash
                  </Button>
                  <Button variant="ghost" onClick={() => void loadDetail(selectedId)}>
                    <Undo2 className="mr-2 h-4 w-4" /> Qayta yuklash
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default WebhookSubscriptionsSettings