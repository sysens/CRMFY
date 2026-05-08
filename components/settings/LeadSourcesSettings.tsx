'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Loader2, Plus, RefreshCw, Save, Trash } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

import { Checkbox } from "@/components/ui/checkbox"
import { api } from "@/lib/client/api"

interface LeadSource {
  id: string
  name: string
  slug: string
  active: boolean
  _count?: { contacts?: number; deals?: number }
}

type NewSource = { name: string; slug: string; active: boolean }

type EditSource = { name: string; slug: string; active: boolean }

const defaultNewSource: NewSource = { name: '', slug: '', active: true }

const LeadSourcesSettings = () => {
  const [sources, setSources] = useState<LeadSource[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newSource, setNewSource] = useState<NewSource>(defaultNewSource)
  const [creating, setCreating] = useState(false)

  const [edits, setEdits] = useState<Record<string, EditSource>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const activeCount = useMemo(() => sources.filter((s) => s.active).length, [sources])

  useEffect(() => {
    void loadSources()
  }, [])

  const loadSources = async () => {
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetch('/api/lead-sources?includeCounts=true')
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Failed to load lead sources')
      const list: LeadSource[] = body.sources || []
      setSources(list)
      const nextEdits: Record<string, EditSource> = {}
      list.forEach((s) => {
        nextEdits[s.id] = { name: s.name, slug: s.slug, active: s.active }
      })
      setEdits(nextEdits)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load lead sources')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

    const handleCreate = async () => {
      if (!newSource.name.trim()) return
      
      const generatedSlug = newSource.name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_')
        .replace(/[^a-z0-9_]/g, '')

      setCreating(true)
      setError(null)
      try {
        await api.request('/api/lead-sources', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: newSource.name.trim(),
            slug: generatedSlug,
            active: newSource.active,
          }),
        })
      setNewSource(defaultNewSource)
      await loadSources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create lead source')
    } finally {
      setCreating(false)
    }
  }

  const handleUpdate = async (source: LeadSource) => {
    const draft = edits[source.id]
    if (!draft) return
    const payload: { name?: string; slug?: string; active?: boolean } = {}
    if (draft.name.trim() !== source.name) payload.name = draft.name.trim()
    if (draft.slug.trim() !== source.slug) payload.slug = draft.slug.trim()
    if (draft.active !== source.active) payload.active = draft.active
    if (Object.keys(payload).length === 0) return

    setSavingId(source.id)
    setError(null)
    try {
      await api.request(`/api/lead-sources/${source.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      await loadSources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update lead source')
    } finally {
      setSavingId(null)
    }
  }

  const handleDelete = async (id: string) => {
    setDeletingId(id)
    setError(null)
    try {
      await api.request(`/api/lead-sources/${id}`, { method: 'DELETE' })
      await loadSources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete lead source')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle>Lid manbalari</CardTitle>
          <CardDescription>Bitimlar va mijozlar uchun ishlatiladigan lid manbalari ierarxiyasini boshqaring.</CardDescription>
        </div>
        <div className="flex items-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
          <div className="flex items-center gap-1">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <span>{activeCount} ta faol</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadSources} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="ml-2">Yangilash</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {error && <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}

        <Card className="border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 shadow-none">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="text-base">Manba yaratish</CardTitle>
                <CardDescription>Sluglar bo&apos;sh bo&apos;lganda avtomatik ravishda yaratiladi.</CardDescription>
              </div>
              <Button onClick={handleCreate} disabled={creating} size="sm" className="gap-2">
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Manba qo&apos;shish
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_180px]">
              <div className="space-y-1">
                <Label>Nomi</Label>
                <Input
                  value={newSource.name}
                  onChange={(e) => setNewSource((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="LinkedIn Ads"
                />
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-neutral-50/80 dark:bg-neutral-950/80 px-3 py-2 md:mt-6">
                <Checkbox
                  id="new-source-active"
                  checked={newSource.active}
                  onCheckedChange={(checked) => setNewSource((prev) => ({ ...prev, active: Boolean(checked) }))}
                />
                <Label htmlFor="new-source-active" className="cursor-pointer text-sm font-normal">
                  Faol
                </Label>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Mavjud manbalar</CardTitle>
                <CardDescription>Lid, mijoz va bitimlarda ishlatiladigan manbalarni shu yerdan yangilang.</CardDescription>
              </div>
              {loading ? <span className="text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda…</span> : null}
            </div>
          </CardHeader>
          <CardContent>
            {sources.length === 0 && !loading ? (
              <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
                Hozircha lid manbalari yo&apos;q.
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-border/70">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nomi</TableHead>
                      <TableHead>Slug</TableHead>
                      <TableHead>Holat</TableHead>
                      <TableHead>Mijozlar</TableHead>
                      <TableHead>Bitimlar</TableHead>
                      <TableHead className="text-right">Amallar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sources.map((source) => (
                      <TableRow key={source.id}>
                        <TableCell>
                          <Input
                            value={edits[source.id]?.name ?? source.name}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [source.id]: { ...(prev[source.id] ?? source), name: e.target.value },
                              }))
                            }
                          />
                        </TableCell>
                        <TableCell className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
                          {source.slug}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Checkbox
                              checked={edits[source.id]?.active ?? source.active}
                              onCheckedChange={(checked) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [source.id]: { ...(prev[source.id] ?? source), active: Boolean(checked) },
                                }))
                              }
                            />
                            <span className="text-sm text-neutral-950 dark:text-neutral-50">{(edits[source.id]?.active ?? source.active) ? 'Faol' : 'Faol emas'}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">
                          {source._count?.contacts ?? '—'}
                        </TableCell>
                        <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">
                          {source._count?.deals ?? '—'}
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleUpdate(source)}
                            disabled={savingId === source.id}
                          >
                            {savingId === source.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            <span className="ml-2">Saqlash</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive/90"
                            onClick={() => handleDelete(source.id)}
                            disabled={deletingId === source.id}
                          >
                            {deletingId === source.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash className="h-4 w-4" />}
                            <span className="ml-2">O'chirish</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </CardContent>
    </Card>
  )
}

export default LeadSourcesSettings
