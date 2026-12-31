"use client"

import { useEffect, useMemo, useState } from "react"
import { Copy, Link2, Loader2, Plus, RefreshCw, Save, Shield, Trash, Undo2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { Checkbox } from "@/components/ui/checkbox"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { api } from "@/lib/client/api"
import { formatUzDate } from "@/lib/shared/uz-date"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { useUnsavedChanges } from "./unsaved-changes"

interface WebhookSubscription {
  id: string
  url: string
  events: string[]
  enabled: boolean
  createdAt: string
  secret?: string
  /** Oxirgi yetkazilmagan xabar; `willRetry` — hali qayta uriniladi */
  lastFailure?: { at: string; error: string; willRetry?: boolean } | null
}

/** "*" barcha voqealarni o'z ichiga oladi, shuning uchun u alohida voqealar bilan birga tanlanmaydi. */
function toggleEvent(events: string[], event: string): string[] {
  if (events.includes(event)) return events.filter((item) => item !== event)
  return event === "*" ? ["*"] : [...events.filter((item) => item !== "*"), event]
}

const EMPTY_SUBSCRIPTION = { url: "", events: ["*"], enabled: true }

const serializeSubscription = ({ url, events, enabled }: Pick<WebhookSubscription, "url" | "events" | "enabled">) =>
  JSON.stringify([url.trim(), [...events].sort(), enabled])

const WebhookSubscriptionsSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [subscriptions, setSubscriptions] = useState<WebhookSubscription[]>([])
  const [allowedEvents, setAllowedEvents] = useState<string[]>([])
  const [maxSubscriptions, setMaxSubscriptions] = useState<number | null>(null)

  const [loading, setLoading] = useState(true)
  // Boshidan true: sahifa ochilishi bilan birinchi yuklash ketadi
  const [refreshing, setRefreshing] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [newSub, setNewSub] = useState<{ url: string; events: string[]; enabled: boolean }>(EMPTY_SUBSCRIPTION)
  const [creating, setCreating] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<WebhookSubscription | null>(null)
  const [savingDetail, setSavingDetail] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const savedDetail = subscriptions.find((subscription) => subscription.id === detail?.id)
  useUnsavedChanges(
    serializeSubscription(newSub) !== serializeSubscription(EMPTY_SUBSCRIPTION) ||
      (detail !== null && savedDetail !== undefined && serializeSubscription(detail) !== serializeSubscription(savedDetail))
  )

  const selectedEvents = useMemo(() => new Set(detail?.events || []), [detail])
  const allowedEventSet = useMemo(() => new Set(allowedEvents), [allowedEvents])
  // Eski obunalarda endi yetkazilmaydigan (qo'llab-quvvatlanmaydigan) voqealar qolgan bo'lishi mumkin.
  const unsupportedDetailEvents = useMemo(
    () => (allowedEvents.length > 0 ? (detail?.events || []).filter((event) => !allowedEventSet.has(event)) : []),
    [allowedEventSet, allowedEvents.length, detail]
  )

  const fetchSubscriptions = () =>
    fetchWithNetworkError("/api/webhook-subscriptions").then(async (res) => {
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Webhook obunalarini yuklab bo'lmadi")
      setSubscriptions(body.webhookSubscriptions || [])
      setAllowedEvents(body.availableEvents || body.allowedEvents || [])
      setMaxSubscriptions(typeof body.maxSubscriptions === "number" ? body.maxSubscriptions : null)
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Webhook obunalarini yuklab bo'lmadi")
    }).finally(() => {
      setLoading(false)
      setRefreshing(false)
    })

  const loadSubscriptions = () => {
    setRefreshing(true)
    setError(null)
    return fetchSubscriptions()
  }

  useEffect(() => {
    void fetchSubscriptions()
  }, [])

  const handleCreate = async () => {
    if (!newSub.url.trim() || newSub.events.length === 0) {
      toast.error("URL va voqealar kiritilishi shart")
      return
    }
    setCreating(true)
    setError(null)
    try {
      const body = await api.request<{ webhookSubscription: WebhookSubscription }>("/api/webhook-subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: newSub.url.trim(), events: newSub.events, enabled: newSub.enabled }),
      })
      const created = body.webhookSubscription as WebhookSubscription
      setDetail(created)
      setSelectedId(created.id)
      setNewSub(EMPTY_SUBSCRIPTION)
      toast.success("Obuna yaratildi")
      await loadSubscriptions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Webhook obunasini yaratib bo'lmadi")
    } finally {
      setCreating(false)
    }
  }

  const loadDetail = async (id: string) => {
    setSavingDetail(true)
    setError(null)
    try {
      const res = await fetchWithNetworkError(`/api/webhook-subscriptions/${id}`)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Obuna ma'lumotlarini yuklab bo'lmadi")
      setDetail(body.webhookSubscription as WebhookSubscription)
      setSelectedId(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Obuna ma'lumotlarini yuklab bo'lmadi")
    } finally {
      setSavingDetail(false)
    }
  }

  const handleSaveDetail = async () => {
    if (!detail) return
    // Qo'llab-quvvatlanmaydigan (hech qachon yuborilmaydigan) voqealar saqlashda olib tashlanadi.
    const eventsToSave =
      allowedEvents.length > 0 ? detail.events.filter((event) => allowedEventSet.has(event)) : detail.events
    if (!detail.url.trim() || eventsToSave.length === 0) {
      toast.error("URL va kamida bitta qo'llab-quvvatlanadigan voqea kiritilishi shart")
      return
    }
    setSavingDetail(true)
    setError(null)
    try {
      const body = await api.request<{ webhookSubscription: WebhookSubscription }>(`/api/webhook-subscriptions/${detail.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: detail.url.trim(), events: eventsToSave, enabled: detail.enabled }),
      })
      setDetail(body.webhookSubscription as WebhookSubscription)
      toast.success("Obuna saqlandi")
      await loadSubscriptions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Obunani saqlab bo'lmadi")
    } finally {
      setSavingDetail(false)
    }
  }

  const handleRegenerate = async () => {
    if (!detail) return
    const confirmed = await confirmAsync({
      title: "Kalitni yangilash",
      message: `Eski kalit darhol ishlamay qoladi. ${detail.url} tomonida yangi kalit kiritilmaguncha imzo tekshiruvi o'tmaydi.`,
      confirmLabel: "Yangilash",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setRegenerating(true)
    setError(null)
    try {
      const body = await api.request<{ webhookSubscription: WebhookSubscription }>(`/api/webhook-subscriptions/${detail.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerateSecret: true }),
      })
      // Faqat kalit yangilanadi: formadagi saqlanmagan URL va voqealar yo'qolmasin.
      const { id, secret } = body.webhookSubscription
      setDetail((prev) => (prev?.id === id ? { ...prev, secret } : prev))
      toast.success("Kalit yangilandi")
      await loadSubscriptions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Kalitni yangilab bo'lmadi")
    } finally {
      setRegenerating(false)
    }
  }

  const copySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret)
      toast.success("Nusxalandi")
    } catch {
      toast.error("Nusxalab bo'lmadi")
    }
  }

  const handleDelete = async ({ id, url }: WebhookSubscription) => {
    const confirmed = await confirmAsync({
      title: "Obunani o'chirish",
      message: `${url} manziliga voqealar endi yuborilmaydi va obuna kaliti yo'qoladi. Buni ortga qaytarib bo'lmaydi.`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDeletingId(id)
    setError(null)
    try {
      await api.request(`/api/webhook-subscriptions/${id}`, { method: "DELETE" })
      toast.success("Obuna o'chirildi")
      await loadSubscriptions()
      if (selectedId === id) {
        setSelectedId(null)
        setDetail(null)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Obunani o'chirib bo'lmadi")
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
          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
          <Button variant="outline" size="sm" onClick={() => void loadSubscriptions()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
        <div className="space-y-1 rounded-lg border border-border/70 bg-neutral-50/80 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-950/80 dark:text-neutral-300">
          <p className="font-semibold text-neutral-950 dark:text-neutral-50">Imzoni tekshirish</p>
          <p>
            Har bir so&apos;rov <code>POST</code> (JSON) bo&apos;lib, quyidagi sarlavhalar bilan yuboriladi:{" "}
            <code>X-CRMFY-Timestamp</code> (unix soniya) va <code>X-CRMFY-Signature: sha256=&lt;hex&gt;</code>, bu yerda
            imzo = <code>HMAC-SHA256(secret, `${"{"}timestamp{"}"}.${"{"}body{"}"}`)</code>.
          </p>
          <p>
            Qabul qiluvchi tomonda imzoni xom (raw) body ustidan hisoblab, doimiy vaqtli taqqoslang va eskirgan
            timestamp&apos;larni (masalan, 5 daqiqadan eski) rad eting. Eski <code>X-Webhook-Signature</code> (faqat body
            ustidan HMAC) moslik uchun hali yuboriladi, lekin replay hujumidan himoya qilmaydi.
          </p>
          <p>
            Redirect&apos;lar kuzatilmaydi (3xx — xato), ichki/xususiy IP manzillarga yuborilmaydi; faqat HTTPS manzillar qabul
            qilinadi.
            {maxSubscriptions !== null ? ` Bitta workspace uchun ko'pi bilan ${maxSubscriptions} ta obuna.` : ""}
          </p>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="min-w-0 border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 shadow-none">
            <CardHeader className="pb-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Yangi obuna</CardTitle>
                  <CardDescription>URL manzilini ko&apos;rsating va qabul qilinadigan voqealarni tanlang.</CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => setNewSub({ url: "", events: ["*"], enabled: true })}>
                  Tozalash
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="webhook-new-url">URL manzili</Label>
                <Input
                  id="webhook-new-url"
                  value={newSub.url}
                  onChange={(e) => setNewSub((p) => ({ ...p, url: e.target.value }))}
                  placeholder="https://example.com/webhooks"
                />
              </div>
              <div className="space-y-2">
                <Label>Voqealar</Label>
                <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-lg border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 p-3 text-sm">
                  {allowedEvents.map((event) => {
                    const checked = newSub.events.includes(event)
                    return (
                      <div key={event} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50">
                        <Checkbox
                          id={`new-event-${event}`}
                          checked={checked}
                          onCheckedChange={() =>
                            setNewSub((prev) => ({ ...prev, events: toggleEvent(prev.events, event) }))
                          }
                        />
                        <label htmlFor={`new-event-${event}`} className="cursor-pointer text-sm font-normal text-neutral-950 dark:text-neutral-50">
                          {event}
                        </label>
                      </div>
                    )
                  })}
                  {allowedEvents.length === 0 && <span className="text-xs text-neutral-500 dark:text-neutral-400">Voqealar yuklanmadi.</span>}
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 px-3 py-2">
                <Checkbox
                  id="new-sub-enabled"
                  checked={newSub.enabled}
                  onCheckedChange={(checked) => setNewSub((p) => ({ ...p, enabled: Boolean(checked) }))}
                />
                <Label htmlFor="new-sub-enabled" className="cursor-pointer text-sm font-normal">
                  Yoqilgan
                </Label>
              </div>
              <Button onClick={() => void handleCreate()} disabled={creating} className="gap-2">
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Obunani yaratish
              </Button>
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Obunalar</h3>
              <Badge variant="secondary">jami {subscriptions.length} ta</Badge>
            </div>
            <div className="overflow-hidden rounded-lg border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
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
                      <TableCell colSpan={4} className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : subscriptions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                        Hozircha webhook obunalari yo'q.
                      </TableCell>
                    </TableRow>
                  ) : (
                    subscriptions.map((sub) => (
                      <TableRow key={sub.id} className={selectedId === sub.id ? "bg-neutral-200 dark:bg-neutral-800" : undefined}>
                        <TableCell className="min-w-40 whitespace-normal text-sm font-medium text-neutral-950 dark:text-neutral-50">
                          <div className="flex items-center gap-2 break-all">
                            <Link2 className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" /> {sub.url}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-normal text-xs text-neutral-500 dark:text-neutral-400">{sub.events.join(", ")}</TableCell>
                        <TableCell className="min-w-32 whitespace-normal text-sm text-neutral-950 dark:text-neutral-50">
                          {sub.enabled ? "Yoqilgan" : "O'chirilgan"}
                          {sub.enabled && sub.lastFailure?.willRetry ? ", lekin xabar yetmayapti" : null}
                          {sub.lastFailure ? (
                            <p className="text-xs text-destructive break-words">
                              {sub.enabled && sub.lastFailure.willRetry ? "Yetkazilmadi, qayta uriniladi" : "Oxirgi yetkazilmagan xabar"}:{" "}
                              {formatUzDate(sub.lastFailure.at, { year: true, time: true })} ({sub.lastFailure.error})
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right text-sm">
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="sm" onClick={() => void loadDetail(sub.id)}>
                              Ko'rish
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive/90"
                              onClick={() => void handleDelete(sub)}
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
              <Card className="border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 shadow-none">
                <CardHeader className="pb-4">
                  <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base">Obuna ma&apos;lumotlari</CardTitle>
                    <CardDescription>ID: {detail.id}</CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>
                    Yopish
                  </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1">
                    <Label htmlFor="webhook-detail-url">URL manzili</Label>
                    <Input
                      id="webhook-detail-url"
                      value={detail.url}
                      onChange={(e) => setDetail({ ...detail, url: e.target.value })}
                      placeholder="https://example.com/webhooks"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Voqealar</Label>
                    {unsupportedDetailEvents.length > 0 && (
                      <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                        Quyidagi voqealar tizimda yuborilmaydi va saqlashda olib tashlanadi: {unsupportedDetailEvents.join(", ")}
                      </p>
                    )}
                    <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-lg border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 p-3 text-sm">
                      {allowedEvents.map((event) => {
                        const checked = selectedEvents.has(event)
                        return (
                          <div key={event} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50">
                            <Checkbox
                              id={`detail-event-${event}`}
                              checked={checked}
                              onCheckedChange={() => setDetail({ ...detail, events: toggleEvent(detail.events, event) })}
                            />
                            <label htmlFor={`detail-event-${event}`} className="text-sm font-normal text-neutral-950 dark:text-neutral-50 cursor-pointer">
                              {event}
                            </label>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 px-3 py-2">
                    <Checkbox
                      id="detail-sub-enabled"
                      checked={detail.enabled}
                      onCheckedChange={(checked) => setDetail({ ...detail, enabled: Boolean(checked) })}
                    />
                    <Label htmlFor="detail-sub-enabled" className="cursor-pointer text-sm font-normal">
                      Yoqilgan
                    </Label>
                  </div>
                {detail.secret && (
                  <div className="space-y-1 rounded-lg border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 p-3">
                    <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Imzo kaliti (secret)</p>
                    <code className="block break-all text-xs text-neutral-950 dark:text-neutral-50">{detail.secret}</code>
                    <Button variant="outline" size="sm" onClick={() => void copySecret(detail.secret ?? "")}>
                      <Copy className="mr-2 h-4 w-4" /> Nusxa olish
                    </Button>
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
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default WebhookSubscriptionsSettings
