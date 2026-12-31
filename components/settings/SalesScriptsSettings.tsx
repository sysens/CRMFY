'use client'

import { useEffect, useState } from 'react'
import { Loader2, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { SalesScriptNodeEditor } from './sales-scripts/SalesScriptNodeEditor'
import {
  createEmptyScriptNode,
  removeScriptNode,
  type SalesScriptRecord,
  type SalesScriptsResponse,
} from './sales-scripts/types'
import { fetchWithNetworkError } from '@/lib/client/error-handling'
import { findScriptStart, SCRIPT_START_MISSING_MESSAGE } from '@/lib/shared/sales-script'
import { useUnsavedChanges } from './unsaved-changes'

function cloneScript(script: SalesScriptRecord): SalesScriptRecord {
  return {
    ...script,
    nodes: script.nodes.map((node) => ({
      ...node,
      tags: [...node.tags],
      // API orqali variantsiz yaratilgan eski qadamlarda options null
      options: (node.options ?? []).map((option) => ({ ...option })),
    })),
  }
}

export default function SalesScriptsSettings({ canEdit = true }: { canEdit?: boolean }) {
  const { confirmAsync } = useConfirmDialog()
  const [scripts, setScripts] = useState<SalesScriptRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<SalesScriptRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadScripts = () =>
    fetchWithNetworkError('/api/sales-scripts', { credentials: 'include', cache: 'no-store' }).then(async (response) => {
      const body = (await response.json().catch(() => ({}))) as SalesScriptsResponse
      if (!response.ok) {
        throw new Error(body.error || 'Skriptlarni yuklab bo\'lmadi')
      }
      const nextScripts = body.scripts ?? []
      setScripts(nextScripts)
      setSelectedId((current) => current && nextScripts.some((script) => script.id === current) ? current : (nextScripts[0]?.id ?? null))
    })

  useEffect(() => {
    loadScripts()
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Skriptlarni yuklab bo\'lmadi'))
      .finally(() => setLoading(false))
  }, [])

  // Tanlangan skript almashsa yoki serverdan yangisi kelsa, qoralama undan qayta olinadi
  const selectedScript = scripts.find((script) => script.id === selectedId) ?? null
  const [draftSource, setDraftSource] = useState(selectedScript)
  if (draftSource !== selectedScript) {
    setDraftSource(selectedScript)
    setDraft(selectedScript && cloneScript(selectedScript))
  }

  const savedScript = scripts.find((script) => script.id === draft?.id)
  const hasUnsavedDraft = savedScript !== undefined && JSON.stringify(cloneScript(savedScript)) !== JSON.stringify(draft)
  useUnsavedChanges(hasUnsavedDraft)

  /** Saqlanmagan o'zgarish bo'lsa so'raydi; davom etish mumkin bo'lsa true qaytaradi */
  const confirmDiscard = async () => {
    if (!hasUnsavedDraft) return true
    return confirmAsync({
      title: "Saqlanmagan o'zgarishlar",
      message: "Skriptdagi saqlanmagan o'zgarishlar yo'qoladi. Davom etilsinmi?",
      confirmLabel: 'Davom etish',
      cancelLabel: 'Bekor qilish',
      variant: 'destructive',
    })
  }

  const handleRefresh = async () => {
    if (!(await confirmDiscard())) return
    setLoading(true)
    setError(null)
    try {
      await loadScripts()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skriptlarni yuklab bo\'lmadi')
    } finally {
      setLoading(false)
    }
  }

  const handleSelect = async (id: string) => {
    if (id !== selectedId && (await confirmDiscard())) setSelectedId(id)
  }

  const handleCreate = async () => {
    if (!(await confirmDiscard())) return
    setCreating(true)
    setError(null)
    try {
      const response = await fetchWithCsrf('/api/sales-scripts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Yangi skript ${scripts.length + 1}`,
          description: '',
          isActive: false,
          nodes: [createEmptyScriptNode(0)],
        }),
      })
      const body = (await response.json().catch(() => ({}))) as SalesScriptsResponse
      if (!response.ok || !body.script) {
        throw new Error(body.error || 'Skript yaratilmadi')
      }
      setScripts((prev) => [body.script!, ...prev])
      setSelectedId(body.script.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skript yaratilmadi')
    } finally {
      setCreating(false)
    }
  }

  const handleSave = async () => {
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: draft.name.trim(),
        description: draft.description?.trim() || null,
        isActive: draft.isActive,
        nodes: draft.nodes.map((node, index) => ({
          id: node.id,
          parentId: node.parentId,
          type: node.type,
          title: node.title.trim(),
          content: node.content.trim(),
          order: Number.isFinite(node.order) ? node.order : index,
          options: node.options
            .filter((option) => option.label.trim())
            .map((option) => ({
              label: option.label.trim(),
              ...(option.nextNodeId ? { nextNodeId: option.nextNodeId } : {}),
            })),
          tags: node.tags,
        })),
      }

      if (!payload.name) {
        throw new Error('Skript nomi majburiy')
      }
      if (payload.isActive && payload.nodes.length === 0) {
        throw new Error('Kamida bitta tugun bo\'lishi kerak')
      }
      if (payload.isActive && payload.nodes.some((node) => !node.title || !node.content)) {
        throw new Error('Har bir tugunda sarlavha va kontent bo\'lishi kerak')
      }
      if (payload.isActive && !findScriptStart(payload.nodes)) {
        throw new Error(SCRIPT_START_MISSING_MESSAGE)
      }

      const response = await fetchWithCsrf(`/api/sales-scripts/${draft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = (await response.json().catch(() => ({}))) as SalesScriptsResponse
      if (!response.ok || !body.script) {
        throw new Error(body.error || 'Skript saqlanmadi')
      }

      setScripts((prev) => prev.map((script) => (script.id === body.script!.id ? body.script! : script)))
      setSelectedId(body.script.id)
      toast.success('Skript saqlandi')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skript saqlanmadi')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!draft) return
    const confirmed = await confirmAsync({
      title: "Skriptni o'chirish",
      message: "Ushbu skript butunlay o'chiriladi. Davom etilsinmi?",
      confirmLabel: "O'chirish",
      cancelLabel: 'Bekor qilish',
      variant: 'destructive',
    })
    if (!confirmed) return

    setDeleting(true)
    setError(null)
    try {
      const response = await fetchWithCsrf(`/api/sales-scripts/${draft.id}`, { method: 'DELETE' })
      const body = (await response.json().catch(() => ({}))) as SalesScriptsResponse
      if (!response.ok) {
        throw new Error(body.error || 'Skript o\'chirilmadi')
      }
      setScripts((prev) => prev.filter((script) => script.id !== draft.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skript o\'chirilmadi')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle>Sotuv skriptlari</CardTitle>
          <CardDescription>Skriptlarni e&apos;lon qilish, qadamlar daraxti va javob variantlarini boshqarish.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={loading}>
            <RefreshCw className="h-4 w-4" />
            <span className="ml-2">Yangilash</span>
          </Button>
          <Button type="button" size="sm" onClick={handleCreate} disabled={!canEdit || creating}>
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span className="ml-2">Yangi skript</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div> : null}
        {!canEdit ? (
          <div className="rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
            Skriptlarni ko'rish mumkin, lekin o'zgartirish uchun &quot;Sozlamalarni tahrirlash&quot; huquqi kerak.
          </div>
        ) : null}

        <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
          <ScrollArea className="max-h-72 rounded-lg border border-border xl:h-[680px] xl:max-h-none">
            <div className="space-y-2 p-3">
              {loading ? (
                <div className="flex items-center justify-center py-10 text-sm text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</div>
              ) : scripts.length === 0 ? (
                <div className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">Skriptlar hali yaratilmagan.</div>
              ) : (
                scripts.map((script) => (
                  <button
                    key={script.id}
                    type="button"
                    onClick={() => void handleSelect(script.id)}
                    className={`w-full rounded-lg border px-3 py-3 text-left transition-colors ${selectedId === script.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40'}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">{script.name}</p>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${script.isActive ? 'bg-emerald-500/10 text-emerald-600' : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'}`}>
                        {script.isActive ? "E'lon qilingan" : 'Qoralama'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{script.description || 'Tavsif yo\'q'}</p>
                    <p className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-400">{script.nodes.length} ta tugun</p>
                  </button>
                ))
              )}
            </div>
          </ScrollArea>

          <div className="space-y-4">
            {!draft ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-16 text-center text-sm text-neutral-500 dark:text-neutral-400">Tahrirlash uchun skript tanlang yoki yangi skript yarating.</div>
            ) : (
              <>
                <div className="grid gap-4 rounded-lg border border-border p-4 md:grid-cols-[1fr_220px]">
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <Label htmlFor="sales-script-name">Nomi</Label>
                      <Input id="sales-script-name" maxLength={255} disabled={!canEdit} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Skript nomi" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="sales-script-description">Tavsif</Label>
                      <Textarea id="sales-script-description" maxLength={500} disabled={!canEdit} value={draft.description ?? ''} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Qayerda ishlatiladi, kim uchun" />
                    </div>
                  </div>
                  <div className="space-y-4 rounded-md border border-border/70 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">E'lon qilish</p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Inbox faqat e'lon qilingan skriptlarni ko'rsatadi.</p>
                      </div>
                      <Switch aria-label="E'lon qilish" checked={draft.isActive} disabled={!canEdit} onCheckedChange={(checked) => setDraft({ ...draft, isActive: checked })} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" onClick={handleSave} disabled={!canEdit || saving}>
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        <span className="ml-2">Saqlash</span>
                      </Button>
                      <Button type="button" variant="ghost" className="text-destructive" onClick={() => void handleDelete()} disabled={!canEdit || deleting}>
                        {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                        <span className="ml-2">O'chirish</span>
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Skript qadamlari</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Savollar ketma-ketligi, javob variantlari va taglar shu yerda boshqariladi.</p>
                    </div>
                    {/* Yangi qadam oxirgisidan keyin ulanadi: "Boshlanish"da qolsa, skriptni o'tkazayotgan xodim unga yetib bora olmaydi */}
                    <Button type="button" variant="outline" size="sm" disabled={!canEdit} onClick={() => setDraft({ ...draft, nodes: [...draft.nodes, createEmptyScriptNode(draft.nodes.length, draft.nodes[draft.nodes.length - 1]?.id ?? null)] })}>
                      <Plus className="h-4 w-4" />
                      <span className="ml-2">Qadam qo'shish</span>
                    </Button>
                  </div>

                  <div className="space-y-3">
                    {draft.nodes.map((node, index) => (
                      <SalesScriptNodeEditor
                        key={node.id}
                        node={node}
                        nodes={draft.nodes}
                        onChange={(nextNode) => setDraft({ ...draft, nodes: draft.nodes.map((item) => (item.id === node.id ? nextNode : item)) })}
                        onRemove={() => setDraft({ ...draft, nodes: removeScriptNode(draft.nodes, node.id) })}
                        disabled={!canEdit}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
