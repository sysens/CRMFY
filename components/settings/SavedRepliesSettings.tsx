"use client"

import { useEffect, useState } from "react"
import { Loader2, Plus, RefreshCw, Save, Trash } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { resolveErrorToastMessage } from "@/lib/client/error-handling"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { INBOX_TEMPLATE_LIMITS } from "@/lib/shared/inbox-template"
import { useUnsavedChanges } from "./unsaved-changes"

interface InboxTemplate {
  id: string
  name: string
  body: string
  shortcut: string | null
}

type Draft = {
  name: string
  body: string
  shortcut: string
}

const defaultDraft: Draft = { name: "", body: "", shortcut: "" }
const toDraft = (template: InboxTemplate): Draft => ({
  name: template.name,
  body: template.body,
  shortcut: template.shortcut || "",
})

interface SavedRepliesSettingsProps {
  canCreate?: boolean
  canEdit?: boolean
  canDelete?: boolean
}

const SavedRepliesSettings = ({ canCreate = true, canEdit = true, canDelete = true }: SavedRepliesSettingsProps) => {
  const { confirmAsync } = useConfirmDialog()
  const [templates, setTemplates] = useState<InboxTemplate[]>([])
  const [loading, setLoading] = useState(true)
  // Boshidan true: sahifa ochilishi bilan birinchi yuklash ketadi
  const [refreshing, setRefreshing] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [draft, setDraft] = useState<Draft>(defaultDraft)
  const [creating, setCreating] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, Draft>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const editedTemplate = templates.find((template) => template.id === editingId)
  useUnsavedChanges(
    JSON.stringify(draft) !== JSON.stringify(defaultDraft) ||
      (editedTemplate !== undefined && JSON.stringify(edits[editedTemplate.id]) !== JSON.stringify(toDraft(editedTemplate)))
  )

  const fetchTemplates = () =>
    fetch("/api/inbox-templates").then(async (res) => {
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Shablonlarni yuklab bo'lmadi")
      setTemplates(body.templates || [])
      const next: Record<string, Draft> = {};
      (body.templates || []).forEach((t: InboxTemplate) => {
        next[t.id] = toDraft(t)
      })
      setEdits(next)
    }).catch((err: unknown) => {
      setError(resolveErrorToastMessage(err, "Shablonlarni yuklab bo'lmadi. Internet aloqasini tekshirib, qayta urinib ko'ring."))
    }).finally(() => {
      setLoading(false)
      setRefreshing(false)
    })

  const loadTemplates = () => {
    setRefreshing(true)
    setError(null)
    return fetchTemplates()
  }

  useEffect(() => {
    void fetchTemplates()
  }, [])

  const handleCreate = async () => {
    if (!draft.name.trim() || !draft.body.trim()) {
      setError("Nomi va matni bo'lishi shart")
      return
    }
    setCreating(true)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/inbox-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          body: draft.body.trim(),
          shortcut: draft.shortcut.trim() || undefined,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Shablonni yaratishda xatolik")
      setDraft(defaultDraft)
      await loadTemplates()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Shablonni yaratishda xatolik")
    } finally {
      setCreating(false)
    }
  }

  const handleUpdate = async (id: string) => {
    const draftEdits = edits[id]
    if (!draftEdits) return
    if (!draftEdits.name.trim() || !draftEdits.body.trim()) {
      setError("Nomi va matni bo'lishi shart")
      return
    }
    setSavingId(id)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/inbox-templates/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draftEdits.name.trim(),
          body: draftEdits.body.trim(),
          shortcut: draftEdits.shortcut.trim() || null,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Shablonni yangilashda xatolik")
      setEditingId(null)
      toast.success("Shablon saqlandi")
      await loadTemplates()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Shablonni yangilashda xatolik")
    } finally {
      setSavingId(null)
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Shablonni o'chirish",
      message: "Ushbu shablonni o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDeletingId(id)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/inbox-templates/${id}`, { method: "DELETE" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Shablonni o'chirishda xatolik")
      await loadTemplates()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Shablonni o'chirishda xatolik")
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Saqlangan javoblar</CardTitle>
          <CardDescription>Kiruvchi xabarlar uchun qayta ishlatiladigan shablonlar.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
          <Button variant="outline" size="sm" onClick={() => void loadTemplates()}>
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
        {!canCreate && !canEdit && !canDelete ? (
          <div className="rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
            Shablonlarni ko'rish mumkin, lekin o'zgartirish uchun &quot;Xabarlarni tahrirlash&quot; huquqi kerak.
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 shadow-none">
            <CardHeader className="pb-4">
              <div className="flex items-center justify-between">
              <div>
                  <CardTitle className="text-base">Yangi javob</CardTitle>
                  <CardDescription>Ixtiyoriy qisqartma bilan qayta ishlatiladigan shablon yarating.</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraft(defaultDraft)
                  setError(null)
                }}
              >
                Tozalash
              </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="saved-reply-name">Nomi</Label>
                <Input
                  id="saved-reply-name"
                  maxLength={INBOX_TEMPLATE_LIMITS.name}
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="saved-reply-shortcut">Qisqartma (ixtiyoriy)</Label>
                <Input
                  id="saved-reply-shortcut"
                  maxLength={INBOX_TEMPLATE_LIMITS.shortcut}
                  value={draft.shortcut}
                  onChange={(e) => setDraft((p) => ({ ...p, shortcut: e.target.value }))}
                  placeholder="/salom"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="saved-reply-body">Matn</Label>
                <Textarea
                  id="saved-reply-body"
                  maxLength={INBOX_TEMPLATE_LIMITS.body}
                  rows={5}
                  value={draft.body}
                  onChange={(e) => setDraft((p) => ({ ...p, body: e.target.value }))}
                  placeholder="Salom {{contact.name}}, ..."
                  className="min-h-32 resize-none"
                />
              </div>
              <Button onClick={() => void handleCreate()} disabled={!canCreate || creating} className="gap-2">
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Yaratish
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Saqlangan javoblar</h3>
              <Badge variant="secondary">jami {templates.length} ta</Badge>
            </div>
            <div className="overflow-hidden rounded-lg border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nomi</TableHead>
                    <TableHead>Qisqartma</TableHead>
                    <TableHead className="text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : templates.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                        Hozircha shablonlar yo'q.
                      </TableCell>
                    </TableRow>
                  ) : (
                    templates.map((tpl) => (
                      <TableRow key={tpl.id}>
                        <TableCell className="min-w-32 whitespace-normal wrap-anywhere text-sm font-medium text-neutral-950 dark:text-neutral-50">
                          {editingId === tpl.id ? (
                            <Input
                              aria-label="Nomi"
                              maxLength={INBOX_TEMPLATE_LIMITS.name}
                              value={edits[tpl.id]?.name || ""}
                              onChange={(e) =>
                                setEdits((prev) => ({ ...prev, [tpl.id]: { ...(prev[tpl.id] || defaultDraft), name: e.target.value } }))
                              }
                            />
                          ) : (
                            tpl.name
                          )}
                        </TableCell>
                        <TableCell className="min-w-24 whitespace-normal wrap-anywhere text-sm text-neutral-500 dark:text-neutral-400">
                          {editingId === tpl.id ? (
                            <Input
                              aria-label="Qisqartma"
                              maxLength={INBOX_TEMPLATE_LIMITS.shortcut}
                              value={edits[tpl.id]?.shortcut || ""}
                              onChange={(e) =>
                                setEdits((prev) => ({ ...prev, [tpl.id]: { ...(prev[tpl.id] || defaultDraft), shortcut: e.target.value } }))
                              }
                              placeholder="/salom"
                            />
                          ) : tpl.shortcut ? (
                            tpl.shortcut
                          ) : (
                            <span className="text-xs text-neutral-500 dark:text-neutral-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-sm">
                          <div className="flex justify-end gap-2">
                            {editingId === tpl.id ? (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleUpdate(tpl.id)}
                                  disabled={savingId === tpl.id}
                                >
                                  {savingId === tpl.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
                                  Saqlash
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setEditingId(null)
                                    setError(null)
                                  }}
                                >
                                  Bekor qilish
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={!canEdit}
                                  onClick={() => {
                                    // Oldin bekor qilingan qoralama emas, saqlangan matn ochiladi
                                    setEdits((prev) => ({
                                      ...prev,
                                      [tpl.id]: toDraft(tpl),
                                    }))
                                    setEditingId(tpl.id)
                                  }}
                                >
                                  Tahrirlash
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="text-red-600 hover:text-red-700"
                                  onClick={() => void handleDelete(tpl.id)}
                                  disabled={!canDelete || deletingId === tpl.id}
                                >
                                  {deletingId === tpl.id ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                  ) : (
                                    <Trash className="mr-2 h-4 w-4" />
                                  )}
                                  O'chirish
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {editingId && (
              <Card className="border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Matn</CardTitle>
                  <CardDescription>Tanlangan javobning asosiy matnini shu yerdan tahrirlang.</CardDescription>
                </CardHeader>
                <CardContent>
                <Textarea
                  aria-label="Matn"
                  maxLength={INBOX_TEMPLATE_LIMITS.body}
                  rows={6}
                  value={edits[editingId]?.body || ""}
                  onChange={(e) =>
                    setEdits((prev) => ({
                      ...prev,
                      [editingId]: { ...(prev[editingId] || defaultDraft), body: e.target.value },
                    }))
                  }
                  className="min-h-36 resize-none"
                />
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default SavedRepliesSettings
